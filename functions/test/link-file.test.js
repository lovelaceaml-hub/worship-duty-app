'use strict';

/* Opening a link a leader gave Little. No network: addresses and answers are made up. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { Readable } = require('node:stream');
const { createLinkReader, publicAddress, guardedLookup, MAX_BYTES } = require('../link-file');

const PDF = Buffer.from('%PDF-1.4 made up');
const PUBLIC = [{ address: '93.184.216.34', family: 4 }];

/* A stand-in for https.request that also asks the reader's own address check,
   as Node does before it connects. */
function web(pages, addresses = {}) {
  const asked = [];
  const resolve = (host, _options, done) => done(null, addresses[host] || PUBLIC);
  const request = (url, options, respond) => {
    const req = new EventEmitter();
    req.end = () => options.lookup(url.hostname, {}, error => {
      if (error) { req.emit('error', error); return; }
      asked.push(url.href);
      const page = pages[url.href] || { status: 404 };
      const response = Readable.from(page.body ? [page.body].flat() : []);
      response.statusCode = page.status || 200;
      response.headers = { 'content-type': page.type || '', ...(page.location ? { location: page.location } : {}), ...page.headers };
      respond(response);
    });
    return req;
  };
  return { read: createLinkReader({ resolve, request }), asked };
}
const reason = code => error => error.details?.reason === code || assert.fail(String(error.details?.reason || error) + ' instead of ' + code);

test('only public addresses count, in IPv4 and IPv6', () => {
  for (const address of ['93.184.216.34', '8.8.8.8', '2606:4700::1111']) assert.equal(publicAddress(address), true, address);
  for (const address of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255',
    '::1', '::', 'fe80::1', 'fd00::1', '::ffff:10.0.0.1', '::ffff:169.254.169.254', '64:ff9b::a9fe:a9fe', '2002:a9fe:a9fe::1', '2001:db8::1', 'not-an-address']) {
    assert.equal(publicAddress(address), false, address);
  }
});

test('the connection goes to the address that was checked, and one closed address refuses the name', async () => {
  const look = (list, options = {}) => new Promise(done => guardedLookup((_host, _options, answer) => answer(null, list))('files.example.com', options, (...result) => done(result)));
  assert.deepEqual(await look(PUBLIC), [null, '93.184.216.34', 4]);
  assert.deepEqual(await look(PUBLIC, { all: true }), [null, PUBLIC]);
  assert.equal((await look([...PUBLIC, { address: '10.0.0.5', family: 4 }]))[0].code, 'EADDRNOTPUBLIC');
  assert.equal((await look([]))[0].code, 'EADDRNOTPUBLIC');
});

test('refuses addresses inside the network, before or after a redirect', async () => {
  const { read, asked } = web({
    'https://files.example.com/a.pdf': { status: 302, location: 'https://metadata.google.internal/computeMetadata/v1/' },
    'https://files.example.com/b.pdf': { status: 302, location: 'http://files.example.com/plain.pdf' },
    'https://files.example.com/c.pdf': { status: 302, location: 'https://inside.example.com/c.pdf' }
  }, { 'inside.example.com': [{ address: '10.0.0.8', family: 4 }] });
  for (const url of ['http://files.example.com/a.pdf', 'https://127.0.0.1/a.pdf', 'https://2130706433/a.pdf', 'https://[::1]/a.pdf', 'https://localhost/a.pdf', 'https://db.internal/a.pdf',
    'https://files.example.com:8443/a.pdf', 'https://me:secret@files.example.com/a.pdf', 'file:///etc/passwd', 'https://inside.example.com/a.pdf',
    'https://files.example.com/a.pdf', 'https://files.example.com/b.pdf', 'https://files.example.com/c.pdf', 'x'.repeat(2001), null]) {
    await assert.rejects(read(url), reason('link-not-allowed'), String(url));
  }
  assert.deepEqual(asked, ['https://files.example.com/a.pdf', 'https://files.example.com/b.pdf', 'https://files.example.com/c.pdf']);
});

test('stops at 4 MB, with or without a declared size, and after a few redirects', async () => {
  const pages = {
    'https://files.example.com/said.pdf': { body: PDF, headers: { 'content-length': String(MAX_BYTES + 1) } },
    'https://files.example.com/unsaid.pdf': { body: Array.from({ length: 5 }, () => Buffer.alloc(1024 * 1024, 1)) },
    'https://files.example.com/loop.pdf': { status: 302, location: '/loop.pdf' }
  };
  const { read, asked } = web(pages);
  await assert.rejects(read('https://files.example.com/said.pdf'), reason('link-too-large'));
  await assert.rejects(read('https://files.example.com/unsaid.pdf'), reason('link-too-large'));
  await assert.rejects(read('https://files.example.com/loop.pdf'), reason('link-unreachable'));
  assert.equal(asked.filter(url => url.endsWith('loop.pdf')).length, 5);
});

test('opens the file behind Google Docs, Drive and published Sheet links', async () => {
  const id = 'MadeUpFile_1234567890';
  const { read } = web({
    ['https://docs.google.com/document/d/' + id + '/export?format=pdf']: { status: 307, location: 'https://doc-08-docstext.googleusercontent.com/export/x' },
    'https://doc-08-docstext.googleusercontent.com/export/x': { body: PDF, type: 'application/pdf', headers: { 'content-disposition': 'attachment; filename="January.pdf"; filename*=UTF-8\'\'January%20duties.pdf' } },
    ['https://drive.usercontent.google.com/download?id=' + id + '&export=download']: { body: Buffer.from('Date,Service,Duty,Member\n'), type: 'application/octet-stream', headers: { 'content-disposition': 'attachment; filename="duties.csv"' } },
    ['https://docs.google.com/spreadsheets/d/e/' + id + '/pub?output=csv&gid=12']: { body: Buffer.from('Date,Service\n'), type: 'text/csv' }
  });
  assert.deepEqual(await read('https://docs.google.com/document/d/' + id + '/edit?usp=sharing#heading=h.1'), { name: 'January duties.pdf', mimeType: 'application/pdf', data: PDF.toString('base64') });
  for (const url of ['https://drive.google.com/file/d/' + id + '/view?usp=drive_link', 'https://drive.google.com/open?id=' + id, 'https://drive.google.com/u/0/file/d/' + id + '/view']) {
    assert.equal((await read(url)).name, 'duties.csv', url);
  }
  assert.equal((await read('https://docs.google.com/spreadsheets/d/e/' + id + '/pubhtml?gid=12')).name, 'Google Sheet.csv');
  await assert.rejects(read('https://drive.google.com/drive/folders/' + id), reason('link-folder'));
  await assert.rejects(read('https://docs.google.com/forms/d/' + id + '/edit'), reason('link-not-allowed'));
});

test('says plainly when a link is private, a web page, empty or another kind of file', async () => {
  const id = 'MadeUpFile_1234567890';
  const at = name => 'https://files.example.com/' + name;
  const { read } = web({
    ['https://docs.google.com/document/d/' + id + '/export?format=pdf']: { status: 302, location: 'https://accounts.google.com/ServiceLogin' },
    ['https://drive.usercontent.google.com/download?id=' + id + '&export=download']: { body: Buffer.from('<!DOCTYPE html><title>Sign in</title>'), type: 'text/html' },
    [at('login.pdf')]: { status: 403 }, [at('gone.pdf')]: { status: 404 }, [at('page')]: { body: Buffer.from('<html>'), type: 'text/html; charset=utf-8' },
    [at('empty.csv')]: { type: 'text/csv' }, [at('tool.exe')]: { body: Buffer.from('MZ\0\0'), type: 'application/octet-stream' },
    [at('notes.docx')]: { body: Buffer.from('PK\x03\x04word/document.xml', 'latin1') },
    [at('duties.xlsx')]: { body: Buffer.from('PK\x03\x04xl/workbook.xml', 'latin1') }
  });
  await assert.rejects(read('https://docs.google.com/document/d/' + id), reason('link-private'));
  await assert.rejects(read('https://drive.google.com/file/d/' + id + '/view'), reason('link-private'));
  await assert.rejects(read(at('login.pdf')), reason('link-private'));
  await assert.rejects(read(at('gone.pdf')), reason('link-unreachable'));
  await assert.rejects(read(at('page')), reason('link-page'));
  await assert.rejects(read(at('empty.csv')), reason('link-empty'));
  await assert.rejects(read(at('tool.exe')), reason('link-type'));
  await assert.rejects(read(at('notes.docx')), reason('link-type'));
  assert.equal((await read(at('duties.xlsx'))).name, 'duties.xlsx');
});
