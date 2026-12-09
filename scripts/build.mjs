/* Builds the Hosting files into dist/.
     node scripts/build.mjs                 a draft-only build for local preview
     WDS_DRAFT_ONLY=0 node scripts/build.mjs  a writable live-profile build
     WDS_DRAFT_ONLY=1 node scripts/build.mjs  an explicit draft-only build
     WDS_MAINTENANCE=1 node scripts/build.mjs   shows the "being updated" screen
     node scripts/build.mjs --out <folder>  builds in a new or empty folder
   Every file reference gets this build's ?v= stamp (asset links and the
   modules' own imports), so a phone never mixes files from two releases.
   firebase.json runs this before every Hosting deploy. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoReal = await fs.realpath(repo);
const outAt = process.argv.indexOf('--out');
const defaultDist = path.join(repo, 'dist');
if (process.argv.filter(argument => argument === '--out').length > 1) {
  throw new Error('Use --out only once.');
}
if (outAt !== -1 && (!process.argv[outAt + 1] || process.argv[outAt + 1].startsWith('--'))) {
  throw new Error('--out needs a path.');
}
const dist = outAt === -1 ? defaultDist : path.resolve(process.argv[outAt + 1]);
const stamp = process.env.RELEASE_STAMP || 'r' + Date.now();
const maintenance = process.env.WDS_MAINTENANCE === '1';
const draftMode = process.env.WDS_DRAFT_ONLY == null ? true : process.env.WDS_DRAFT_ONLY === '1';
if (process.env.WDS_MAINTENANCE != null && !['0', '1'].includes(process.env.WDS_MAINTENANCE)) {
  throw new Error('WDS_MAINTENANCE must be 0 or 1.');
}
if (process.env.WDS_DRAFT_ONLY != null && !['0', '1'].includes(process.env.WDS_DRAFT_ONLY)) {
  throw new Error('WDS_DRAFT_ONLY must be 0 or 1.');
}
if (!/^[A-Za-z0-9]+$/.test(stamp)) throw new Error('The release stamp may use letters and digits only.');

const FILES = ['index.html', 'permissions-data.js', 'permissions.js', 'firebase-config.js', 'song-lib.js', 'song-seed.js', 'sw.js', 'manifest.json', 'icon.svg'];
async function canonicalPath(candidate) {
  let current = path.resolve(candidate);
  const suffix = [];
  while (true) {
    try {
      const actual = await fs.realpath(current);
      return path.join(actual, ...suffix);
    } catch (error) {
      if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error;
      const parent = path.dirname(current);
      if (parent === current) throw error;
      suffix.unshift(path.basename(current));
      current = parent;
    }
  }
}
function sameOrNested(left, right) {
  const a = path.resolve(left).toLowerCase();
  const b = path.resolve(right).toLowerCase();
  return a === b || a.startsWith(b + path.sep) || b.startsWith(a + path.sep);
}
if (dist !== defaultDist) {
  const canonicalDist = await canonicalPath(dist);
  const sourceRoots = await Promise.all(['app', 'styles'].map(folder => fs.realpath(path.join(repo, folder))));
  // Preserve safe empty output folders elsewhere in the checkout. Reject the
  // repository itself/ancestors and any destination overlapping source trees,
  // including symlink aliases and case aliases on macOS.
  const outLower = path.resolve(canonicalDist).toLowerCase();
  const repoLower = path.resolve(repoReal).toLowerCase();
  const isRepoOrAncestor = outLower === repoLower || repoLower.startsWith(outLower + path.sep);
  if (isRepoOrAncestor || sourceRoots.some(source => sameOrNested(canonicalDist, source))) {
    throw new Error('A custom --out path cannot overlap the repository root or source folders.');
  }
}

async function listFiles(folder, extension) {
  const out = [];
  for (const entry of await fs.readdir(path.join(repo, folder), { withFileTypes: true })) {
    const relative = path.join(folder, entry.name);
    if (entry.isDirectory()) out.push(...await listFiles(relative, extension));
    else if (path.extname(entry.name) === extension) out.push(relative);
  }
  return out;
}

/* Stamp relative module imports: from './x.js', import './x.js', import('../x.js'). */
const IMPORT = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])(\.{1,2}\/[^'"?]+\.js)\2/g;
function stampImports(text) {
  return text.replace(IMPORT, (_all, lead, quote, file) => lead + quote + file + '?v=' + stamp + quote);
}

const files = FILES.concat(...await Promise.all([listFiles('app', '.js'), listFiles('styles', '.css')]));
if (dist === defaultDist) {
  await fs.rm(dist, { recursive: true, force: true });
} else {
  // A custom output may be a user's working directory. Never clear it.
  await fs.mkdir(dist, { recursive: true });
  if ((await fs.readdir(dist)).length) throw new Error('--out needs a new or empty folder.');
}
for (const file of files) {
  const target = path.join(dist, file);
  await fs.mkdir(path.dirname(target), { recursive: true });
  if (!/\.(js|css|html|json)$/.test(file)) { await fs.copyFile(path.join(repo, file), target); continue; }
  let text = (await fs.readFile(path.join(repo, file), 'utf8')).replaceAll('?v=DEV', '?v=' + stamp);
  if (file === 'app/preview.js') {
    text = 'export const draftOnly = ' + draftMode + ';\n';
  }
  if (file.startsWith('app' + path.sep)) text = stampImports(text);
  if (file === 'sw.js') text = text.replace("const RELEASE = 'DEV';", "const RELEASE = '" + stamp + "';");
  if (file === 'index.html' && maintenance) {
    if (!text.includes('<html lang="en"')) throw new Error('index.html has no <html lang="en" to mark for maintenance.');
    text = text.replace('<html lang="en"', '<html lang="en" data-maintenance="on"');
  }
  if (file === 'index.html' && !draftMode) {
    text = text.replace(/\s*<aside class="luna-preview-notice">[\s\S]*?<\/aside>/, '');
  }
  if (text.includes('?v=DEV') || text.includes("RELEASE = 'DEV'")) throw new Error(file + ' still has an unstamped reference.');
  if (file.startsWith('app' + path.sep) && /(\bfrom\s*|\bimport\s*\(?\s*)['"]\.{1,2}\/[^'"?]+\.js['"]/.test(text)) throw new Error(file + ' has an unstamped import.');
  await fs.writeFile(target, text);
}

let commit = '';
try { commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim(); } catch (_error) { /* not a git checkout */ }
await fs.writeFile(path.join(dist, 'release.json'), JSON.stringify({ release: stamp, commit, maintenance, draftOnly: draftMode, builtAt: new Date().toISOString() }, null, 2));
console.log('Built ' + (path.relative(repo, dist) || '.') + ' (' + files.length + ' files, release ' + stamp + (commit ? ', commit ' + commit : '') + (maintenance ? ', maintenance screen on' : '') + ').');
