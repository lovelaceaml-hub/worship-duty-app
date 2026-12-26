'use strict';

/* Reads one file from a link a leader gave Little, so the app can treat it like
   an attached file. Only the server fetches it, so the rules are strict: https
   on the usual port, a public address (checked for the very connection used, on
   every redirect), a few redirects, a short wait and 4 MB. What comes back is
   data for review; nothing in it is ever run or followed. */
const https = require('node:https');
const dns = require('node:dns');
const { BlockList, isIP } = require('node:net');
const { refusal } = require('./refusals');

const MAX_BYTES = 4 * 1024 * 1024;
const MAX_REDIRECTS = 4;
const TIMEOUT_MS = 20_000;
const GOOGLE_ID = '([A-Za-z0-9_-]{10,200})';

const closed = new BlockList();
for (const [network, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]]) closed.addSubnet(network, bits, 'ipv4');
// Only 2000::/3 is public IPv6. These parts of it carry another address inside or are reserved.
const publicV6 = new BlockList();
publicV6.addSubnet('2000::', 3, 'ipv6');
for (const [network, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) closed.addSubnet(network, bits, 'ipv6');

function publicAddress(address) {
  const family = isIP(address);
  if (family === 4) return !closed.check(address, 'ipv4');
  return family === 6 && publicV6.check(address, 'ipv6') && !closed.check(address, 'ipv6');
}

const refuse = (reason, message) => refusal('failed-precondition', reason, message);
const notAllowed = () => refuse('link-not-allowed', 'Little can’t open that link. Use a Google Sheets, Docs or Drive link, or a direct https link to the file.');
const tooLarge = () => refuse('link-too-large', 'That file is over 4 MB. Save a smaller copy, or attach it here.');
const unreachable = () => refuse('link-unreachable', 'That link did not open. Check it, or attach the file here.');
const googlePrivate = () => refuse('link-private', 'That Google file is private, so Little can’t open it. Download it and attach it here, or set Share to “Anyone with the link”.');

/* Node connects to exactly the address this returns, so a name cannot be
   checked as one address and then opened as another. */
function guardedLookup(resolve = dns.lookup) {
  return (hostname, options, callback) => resolve(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error);
    if (!addresses.length || !addresses.every(item => publicAddress(item.address))) {
      return callback(Object.assign(new Error('Address not allowed'), { code: 'EADDRNOTPUBLIC' }));
    }
    if (options && options.all) return callback(null, addresses);
    return callback(null, addresses[0].address, addresses[0].family);
  });
}

function checkedUrl(value) {
  let url;
  try { url = new URL(value); } catch (_error) { throw notAllowed(); }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (url.protocol !== 'https:' || url.port || url.username || url.password || isIP(host) || !host.includes('.') ||
    /(^|\.)(localhost|local|internal|intranet|lan|home|corp)\.?$/i.test(host)) throw notAllowed();
  url.hash = '';
  return url;
}

/* A Google link opens a viewer, so ask for the file behind it. */
function googleFile(url) {
  const path = url.pathname.replace(/\/u\/\d+(?=\/)/, '');
  if (url.hostname === 'docs.google.com') {
    const published = /^\/spreadsheets\/d\/e\/([A-Za-z0-9_-]{10,200})\/pub(?:html)?$/.exec(path);
    if (published) {
      const gid = url.searchParams.get('gid');
      return { url: 'https://docs.google.com/spreadsheets/d/e/' + published[1] + '/pub?output=csv' + (/^\d{1,12}$/.test(gid || '') ? '&gid=' + gid : ''), name: 'Google Sheet.csv' };
    }
    const document = new RegExp('^/document/d/' + GOOGLE_ID + '(?:/|$)').exec(path);
    if (document) return { url: 'https://docs.google.com/document/d/' + document[1] + '/export?format=pdf', name: 'Google Doc.pdf' };
    const slides = new RegExp('^/presentation/d/' + GOOGLE_ID + '(?:/|$)').exec(path);
    if (slides) return { url: 'https://docs.google.com/presentation/d/' + slides[1] + '/export/pdf', name: 'Google Slides.pdf' };
    throw notAllowed();
  }
  if (url.hostname === 'drive.google.com') {
    if (/\/folders\//.test(path)) throw refuse('link-folder', 'That link opens a Drive folder. Send the link to one file.');
    const id = (new RegExp('^/file/d/' + GOOGLE_ID + '(?:/|$)').exec(path) || [])[1] ||
      (/^\/(?:open|uc)$/.test(path) && new RegExp('^' + GOOGLE_ID + '$').test(url.searchParams.get('id') || '') ? url.searchParams.get('id') : '');
    if (!id) throw notAllowed();
    const target = new URL('https://drive.usercontent.google.com/download');
    target.searchParams.set('id', id);
    target.searchParams.set('export', 'download');
    const key = url.searchParams.get('resourcekey');
    if (/^[A-Za-z0-9_-]{1,80}$/.test(key || '')) target.searchParams.set('resourcekey', key);
    return { url: target.href, name: 'Google Drive file' };
  }
  return null;
}
const googleHost = host => /^(?:docs|drive|drive\.usercontent)\.google\.com$/.test(host) || /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.googleusercontent\.com$/.test(host);

/* One GET. Resolves to { status, location, type, disposition, body }. */
function get(url, { lookup, signal, request = https.request }) {
  return new Promise((resolve, reject) => {
    const req = request(url, { method: 'GET', agent: false, lookup, signal, maxHeaderSize: 16 * 1024,
      headers: { Accept: '*/*', 'Accept-Encoding': 'identity', 'User-Agent': 'worship-duty-file-reader' } }, response => {
      const { statusCode: status, headers } = response;
      const answer = { status, location: headers.location, type: String(headers['content-type'] || '').toLowerCase(), disposition: String(headers['content-disposition'] || '') };
      if (status !== 200) { response.destroy(); resolve(answer); return; }
      if (Number(headers['content-length'] || 0) > MAX_BYTES) { response.destroy(); reject(tooLarge()); return; }
      const chunks = [];
      let size = 0;
      response.on('data', chunk => {
        size += chunk.length;
        if (size > MAX_BYTES) { response.destroy(); reject(tooLarge()); return; }
        chunks.push(chunk);
      });
      response.on('end', () => resolve({ ...answer, body: Buffer.concat(chunks) }));
      response.on('error', reject);
      response.on('aborted', () => reject(new Error('The answer stopped early')));
    });
    req.on('error', reject);
    req.end();
  });
}

/* What the bytes are, whatever the site calls them: [extension, type]. */
function fileType(body, type, name) {
  const ascii = body.toString('latin1', 0, 16);
  if (body.subarray(0, 1024).includes('%PDF-')) return ['pdf', 'application/pdf'];
  if (ascii.startsWith('\x89PNG\r\n')) return ['png', 'image/png'];
  if (body[0] === 255 && body[1] === 216 && body[2] === 255) return ['jpg', 'image/jpeg'];
  if (ascii.startsWith('RIFF') && ascii.slice(8, 12) === 'WEBP') return ['webp', 'image/webp'];
  if (/^ftyp(?:heic|heix|hevc|mif1|msf1)/.test(ascii.slice(4))) return ['heic', 'image/heic'];
  if (ascii.startsWith('PK\x03\x04')) return body.includes('xl/workbook.xml') ? ['xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'] : null;
  const start = body.toString('utf8', 0, 512).replace(/^\uFEFF/, '').trimStart();
  if (/^text\/html/.test(type) || /^<(?:!doctype|html|\?xml|head|body)/i.test(start)) return ['html', 'text/html'];
  if (!body.includes(0) && (/^text\/|csv/.test(type) || /\.(?:csv|tsv|txt)$/i.test(name))) {
    return type.includes('tab-separated') || /\.tsv$/i.test(name) ? ['tsv', 'text/tab-separated-values'] : ['csv', 'text/csv'];
  }
  return null;
}

function fileName(answer, url, fallback) {
  const star = /filename\*=(?:UTF-8|utf-8)''([^;]+)/.exec(answer.disposition);
  const plain = /filename="?([^";]+)"?/.exec(answer.disposition);
  let name = fallback;
  try { name = decodeURIComponent(star ? star[1] : plain ? plain[1] : fallback || url.pathname.split('/').pop()); } catch (_error) { /* the fallback stands */ }
  return String(name || 'File').replace(/[\p{C}/\\<>]+/gu, ' ').trim().slice(0, 80) || 'File';
}

function createLinkReader({ resolve, request, timeout = TIMEOUT_MS } = {}) {
  const lookup = guardedLookup(resolve);
  /* { name, mimeType, data (base64) } of the file behind a link. */
  return async value => {
    if (typeof value !== 'string' || value.length > 2000) throw notAllowed();
    const given = checkedUrl(value);
    const google = googleFile(given);
    let url = google ? checkedUrl(google.url) : given;
    const signal = AbortSignal.timeout(timeout);
    let answer;
    try {
      for (let hop = 0; ; hop++) {
        answer = await get(url, { lookup, signal, request });
        if (answer.status < 300 || answer.status >= 400 || !answer.location) break;
        if (hop === MAX_REDIRECTS) throw unreachable();
        const next = new URL(answer.location, url);
        if (google && next.hostname === 'accounts.google.com') throw googlePrivate();
        url = checkedUrl(next.href);
        if (google && !googleHost(url.hostname)) throw unreachable();
      }
    } catch (error) {
      if (error && error.details && error.details.reason) throw error;
      if (error && error.code === 'EADDRNOTPUBLIC') throw notAllowed();
      throw unreachable();
    }
    if (google && [401, 403, 404].includes(answer.status)) throw googlePrivate();
    if (answer.status === 401 || answer.status === 403) throw refuse('link-private', 'That link needs a sign-in, so Little can’t open it. Download the file and attach it here.');
    if (answer.status !== 200) throw unreachable();
    if (!answer.body.length) throw refuse('link-empty', 'That file is empty.');
    const name = fileName(answer, url, google ? google.name : '');
    const found = fileType(answer.body, answer.type, name);
    if (found && found[0] === 'html') {
      throw google ? googlePrivate() : refuse('link-page', 'That link opens a web page, not a file. Save the file and attach it here, or send a direct link to it.');
    }
    if (!found) throw refuse('link-type', 'Little can’t read that kind of file. Use a PDF, photo, Excel (.xlsx) or CSV file.');
    const [extension, mimeType] = found;
    return { name: name.replace(/\.[a-z0-9]{1,5}$/i, '') + '.' + extension, mimeType, data: answer.body.toString('base64') };
  };
}

module.exports = { createLinkReader, publicAddress, guardedLookup, MAX_BYTES };
