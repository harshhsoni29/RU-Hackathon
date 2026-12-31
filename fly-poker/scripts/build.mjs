/** Copy the static game into dist/ for Vercel. Party server code stays in api/. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(new URL('../package.json', import.meta.url)));
const dist = path.join(root, 'dist');

const KEEP = new Set(['index.html', 'favicon.png', 'favicon.svg', 'preview.jpg']);
const DIRS = ['src', 'assets', 'config'];

function copy(from, to) {
  const stat = fs.statSync(from);
  if (stat.isDirectory()) {
    fs.mkdirSync(to, { recursive: true });
    for (const name of fs.readdirSync(from)) {
      if (name.startsWith('.') || name.endsWith('.md')) continue;
      copy(path.join(from, name), path.join(to, name));
    }
    return;
  }
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
}

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });
for (const name of KEEP) copy(path.join(root, name), path.join(dist, name));
for (const name of DIRS) copy(path.join(root, name), path.join(dist, name));
console.log(`built ${dist}`);
