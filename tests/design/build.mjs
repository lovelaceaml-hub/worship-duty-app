// Offline design review. This tool lives outside the Hosting allowlist.
// Usage: node tests/design/build.mjs /path/to/baseline /path/to/comparison.html
import fs from 'node:fs';
import {packageGallery} from './gallery.mjs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const { build } = createRequire(import.meta.url)('esbuild');
const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../..');
const read = file => fs.readFileSync(path.join(here, file), 'utf8');
const [before, output, syncConfig, archive] = process.argv.slice(2);
if (!before || !output) throw Error('Supply a baseline folder and an output HTML file');
const escape = value => JSON.stringify(value).replaceAll('<', '\\u003c');

async function bundle(root) {
  const load = name => fs.readFileSync(path.join(root, name), 'utf8');
  const index = load('index.html').replace(/<aside class="preview-notice">[\s\S]*?<\/aside>/, '');
  const styles = Array.from(index.matchAll(/<link rel="stylesheet" href="([^?"]+)/g), m => load(m[1]));
  styles.push(load('styles/presider.css'));
  const { outputFiles } = await build({
    absWorkingDir: root, entryPoints: ['app/main.js'], format: 'iife', define: { 'import.meta.url': '"https://demo.invalid/"' }, bundle: true, write: false, minify: true,
    plugins: [{ name: 'fixture-only', setup(ctx) {
      ctx.onLoad({ filter: /app\/(preview|firebase|main|presider\/assets)\.js$/ }, ({ path: file }) => {
        const name = path.relative(root, file);
        let contents = load(name);
        if (name === 'app/preview.js') contents = 'export const draftOnly = false;';
        if (name === 'app/main.js') contents = contents.replace('  watchReleases();', '');
        if (name === 'app/firebase.js') {
          contents = contents.replaceAll("import(SDK + 'firebase-", "import('../tests/fake/firebase-");
          if (contents.includes('import(SDK') || !contents.includes('tests/fake/firebase-app')) throw Error('Unexpected SDK loader');
        }
        if (name === 'app/presider/assets.js') contents = 'export async function loadSongSeed(){} export async function loadPlannerAssets(){}';
        return { contents };
      });
    }}]
  });
  if (outputFiles[0].text.includes('www.gstatic.com/firebasejs/') || outputFiles[0].text.includes('serviceWorker.register(')) throw Error('Live loader in bundle');
  const embed = source => source.replace(/assets\/sheep\/[\w-]+\.webp(?:\?v=DEV)?/g, url =>
    'data:image/webp;base64,' + fs.readFileSync(path.join(root, url.split('?')[0])).toString('base64'));
  return {
    shell: embed(index.replace(/<link [^>]*>|<script [^>]*><\/script>/g, '')),
    css: embed(styles.join('\n')), app: embed(outputFiles[0].text),
    setup: ['permissions-data.js','permissions.js','tests/fake/fixture.js','song-seed.js','song-lib.js'].map(load).join('\n;\n')
  };
}

const assets = {};
for (const file of ['lyrics/search.json', ...fs.readdirSync(path.join(repo, 'assets/motion')).filter(name => name.endsWith('.json')).map(name => 'motion/' + name)]) {
  assets['assets/' + file] = read('../../assets/' + file);
}
const payload = {
  versions: [await bundle(fs.realpathSync(before)), await bundle(repo)],
  init: read('fixture.js'), player: read('../../vendor/lottie_light.min.js'), assets,
  license: read('../../vendor/lottie-web-LICENSE.md')
};
// Scope approvals to these app versions, independently of viewer-only updates.
const serialized = escape(payload);
const revision = createHash('sha256').update(serialized).digest('hex').slice(0, 12);
const gallery=packageGallery(archive,output);
let viewer = read('review.html')
  .replace('/*GALLERY_DATA*/',()=>escape(gallery))
  .replace('/*WORKSPACE_STYLES*/',()=>read('workspace.css'))
  .replace('/*WORKSPACE_SCRIPT*/',()=>read('workspace.js'))
  .replace('/*ITEM_EDITS*/',()=>read('item-edits.js'))
  .replace('/*FEEDBACK_STYLES*/', () => read('feedback.css'))
  .replace('<!--FEEDBACK-->', () => read('feedback.html'))
  .replace('/*FEEDBACK_SCRIPT*/', () => read('feedback.js').replace('__REVISION__', revision))
  .replace('/*BUNDLES*/', () => serialized);
if(gallery.length) viewer=viewer.replace('img-src data: blob:',"img-src 'self' data: blob:");
if (syncConfig) {
  // The optional published reviewer has its own test project and one allowed host.
  const config = JSON.parse(fs.readFileSync(syncConfig,'utf8'));
  if (config.projectId!=='lv-zion-duties-test' ||
      config.databaseURL!=='https://lv-zion-duties-test-default-rtdb.firebaseio.com' ||
      config.authDomain!=='lv-zion-duties-test.firebaseapp.com' ||
      !/^lv-zion-duties--phone-review-[a-z0-9-]+\.web\.app$/.test(config.domain) ||
      !/^Design-Review-[A-Za-z0-9]+$/.test(config.tenantId) ||
      Object.keys(config).some(k=>!['appId','apiKey','projectId','databaseURL','authDomain','domain','tenantId'].includes(k)))
    throw Error('Only the isolated design reviewer may use sync');
  const sync = await build({entryPoints:[path.join(here,'cloud.mjs')],bundle:true,write:false,
    minify:true,platform:'browser',format:'iife',globalName:'ReviewCloud'});
  viewer = viewer.replace("connect-src 'none'", 'connect-src https://identitytoolkit.googleapis.com https://securetoken.googleapis.com wss://*.firebaseio.com')
    .replace('</style>', () => read('cloud.css')+'\n</style>')
    .replace('<!--SYNC_STATUS-->', '<button id="cloud" aria-haspopup="dialog" aria-live="polite">Sync</button>')
    .replace('<!--SYNC_DETAILS-->', '<button id="cloud-details" aria-haspopup="dialog">Sign in to save to Firebase</button>')
    .replace('</main>', () => '</main>\n'+read('cloud.html'))
    .replace('/*SYNC_MODULE*/', () => sync.outputFiles[0].text)
    .replace('/*START_SYNC*/', () => `cloud=ReviewCloud.start(${escape(config)}, {
      revision, prefix, keys, read, write, title, details, current,
      get:key=>decisions.get(key),
      apply(key,row) {
        if(row) decisions.set(key,row);
        else decisions.delete(key);
        write(key,row);
        if(undo?.key===key) undo=null;
        updateReview();
        if(!editing) previewEdits();
        if($('#review').open) renderList();
      }
    });`);
}
fs.writeFileSync(output, viewer);
console.log('Wrote', output);
