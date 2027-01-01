/* Local server for the app's source files.
     node scripts/serve.mjs            the app, connected to the real Firebase project
     node scripts/serve.mjs --fake     the app with an in-memory Firebase and made-up
                                       members (tests/fake), for development and tests
     --port 5174 (default)             --root dist to serve a build instead
     --host 0.0.0.0                    let other devices on the network open it (for
                                       phone testing); by default only this computer can
   Fake mode never contacts Firebase: the Firebase SDK addresses are mapped to
   tests/fake/ and firebase-config.js is replaced with a dummy. From the
   repository only the app's own files are served (what scripts/build.mjs
   ships), never .git, functions/ or local settings. */
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isHostingFile } from './hosting-files.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => { const at = args.indexOf(name); return at === -1 ? fallback : args[at + 1]; };
const fake = args.includes('--fake');
const port = Number(option('--port', 5174));
const host = option('--host', '127.0.0.1');
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = await fs.realpath(path.resolve(repo, option('--root', '.')));
const fakes = path.join(repo, 'tests', 'fake');

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
const SDK = 'https://www.gstatic.com/firebasejs/12.19.0/';
const FAKES = ['app', 'firestore', 'auth', 'functions', 'messaging'];
async function page(file) {
  let text = await fs.readFile(file, 'utf8');
  if (!fake) return text;
  // This server loads only the in-memory SDK. The Hosting preview banner
  // describes a different environment with a live schedule and drafts.
  text = text.replace(/<aside class="preview-notice">[\s\S]*?<\/aside>/,
    '<aside class="preview-notice"><strong>Sample data only</strong><span>Resets on reload</span></aside>');
  const imports = Object.fromEntries(FAKES.map(name => [SDK + 'firebase-' + name + '.js', '/tests/fake/firebase-' + name + '.js']));
  text = text.replace(/<link rel="modulepreload"[^>]*>\n?/g, '');
  text = text.replace('<head>', '<head>\n<script>window.WD_FAKE = true;</script>\n<script type="importmap">' + JSON.stringify({ imports }) + '</script>');
  return text.replace(/(<script src="permissions\.js[^"]*"><\/script>)/, '$1\n<script>try{for(const s of [localStorage,sessionStorage])s.setItem("wds-welcome-seen",\'{"*":1}\')}catch(e){} if(location.search.includes("auto=")){const R=Date,d=R.UTC(2026,6,7,19)-R.now();window.Date=class extends R{constructor(...a){a.length?super(...a):super(R.now()+d)}static now(){return R.now()+d}};window.__fixtureOverrides={patch:{"app/settings":{features:{swaps:false}},"schedule/2026-07-18_morning":{assignments:{"Usher Door":"S. Naomi","Usher Front":"S. Leah"}},"schedule/2026-07-18_afternoon":{assignments:{"Usher Door":"S. Esther"}}}};}</script><script src="/tests/fake/fixture.js"></script><script type="module" src="/tests/fake/device.js"></script>');
}

/* `file` when it lies inside `folder`, else null. */
function inside(folder, file) {
  const relative = path.relative(folder, file);
  return relative && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative) ? relative : null;
}

/* The file a request asks for, or a status code saying why not. */
function resolve(address) {
  let wanted;
  try { wanted = decodeURIComponent(new URL(address, 'http://localhost').pathname); }
  catch (_error) { return 400; }
  if (wanted.includes('\0')) return 400;
  if (fake && wanted.startsWith('/tests/fake/')) {
    const file = path.join(repo, wanted);
    return inside(fakes, file) ? file : 403;
  }
  const file = path.join(root, wanted === '/' ? 'index.html' : wanted);
  const relative = inside(root, file);
  if (!relative) return 403;
  if (!isHostingFile(relative) && !(root !== repo && relative === 'release.json')) return 404;
  return file;
}

const server = http.createServer(async (request, response) => {
  if (request.method === 'POST' && request.url.startsWith('/device-')) {
    let body = ''; for await (const chunk of request) body += chunk;
    if (request.url === '/device-planner') {
      const { planner } = await import('../tests/device/planner.mjs');
      response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(await planner(JSON.parse(body)))); return;
    }
    if (request.url === '/device-shot' && process.env.DEVICE_SHOT) {
      const { execFile } = await import('node:child_process');
      await new Promise(done => execFile('sh', ['-c', process.env.DEVICE_SHOT], { env: { ...process.env, NAME: JSON.parse(body).name.replace(/[^a-z-]/g, '') } }, done));
    } else if (request.url === '/device-report') await fs.appendFile(process.env.DEVICE_REPORT || '/tmp/device-report.jsonl', body + '\n');
    response.writeHead(204).end(); return;
  }
  const found = resolve(request.url);
  if (typeof found === 'number') { response.writeHead(found, { 'Content-Type': 'text/plain' }).end(http.STATUS_CODES[found]); return; }
  try {
    const file = await fs.realpath(found);
    if (file !== found || !(await fs.stat(file)).isFile()) {
      response.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
      return;
    }
    const type = TYPES[path.extname(file)] || 'application/octet-stream';
    let body;
    if (fake && path.basename(file) === 'firebase-config.js') body = 'window.FIREBASE_CONFIG = { projectId: "fake" };\n';
    else if (fake && file === path.join(root, 'app', 'preview.js') && !args.includes('--draft-only')) body = 'export const draftOnly = false;';
    else if (path.extname(file) === '.html') body = await page(file);
    else body = await fs.readFile(file);
    response.writeHead(200, { 'Content-Type': type + (type.startsWith('text/') ? '; charset=utf-8' : ''), 'Cache-Control': 'no-store' });
    response.end(body);
  } catch (_error) {
    response.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
  }
});
// --port 0 takes a free port; the line below names the one it got.
server.listen(port, host, () => {
  console.log('Serving ' + (path.relative(repo, root) || '.') + ' at http://' + (host === '127.0.0.1' ? 'localhost' : host) + ':' + server.address().port + (fake ? ' with the fake Firebase' : ''));
});
