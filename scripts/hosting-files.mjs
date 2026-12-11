import fs from 'node:fs/promises';
import path from 'node:path';

const ROOT_FILES = ['index.html', 'permissions-data.js', 'permissions.js', 'firebase-config.js', 'song-lib.js', 'song-seed.js', 'sw.js', 'manifest.json', 'icon.svg'];
const FOLDERS = { app: ['.js'], styles: ['.css'], assets: ['.webp', '.json'], vendor: ['.js'] };

export const hostingPaths = [...ROOT_FILES, ...Object.keys(FOLDERS)];

export function isHostingFile(relative) {
  if (ROOT_FILES.includes(relative)) return true;
  const [folder, ...parts] = relative.split(path.sep);
  return Object.hasOwn(FOLDERS, folder) && parts.length > 0 &&
    parts.every(part => part && !part.startsWith('.')) && FOLDERS[folder].includes(path.extname(relative));
}

export async function hostingFiles(root) {
  async function list(folder) {
    if (!(await fs.lstat(path.join(root, folder))).isDirectory()) throw new Error(folder + ' must be a directory.');
    const files = [];
    for (const entry of await fs.readdir(path.join(root, folder), { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const relative = path.join(folder, entry.name);
      if (entry.isDirectory()) files.push(...await list(relative));
      else if (entry.isFile() && isHostingFile(relative)) files.push(relative);
    }
    return files;
  }

  for (const file of ROOT_FILES) {
    if (!(await fs.lstat(path.join(root, file))).isFile()) throw new Error(file + ' must be a regular file.');
  }
  return ROOT_FILES.concat(...await Promise.all(Object.keys(FOLDERS).map(list)));
}
