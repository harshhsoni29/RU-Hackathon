/** Fail if imports, assets, or the Vercel function bundle would break on a case-sensitive host. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(new URL('../package.json', import.meta.url)));
const problems = [];

function realCase(file) {
  const parts = path.resolve(file).split(path.sep);
  let cur = parts[0] === '' ? path.sep : parts[0];
  for (const part of parts.slice(parts[0] === '' ? 1 : 1)) {
    if (!part) continue;
    let names;
    try { names = fs.readdirSync(cur); }
    catch { return null; }
    const hit = names.find((n) => n === part);
    if (!hit) {
      const loose = names.find((n) => n.toLowerCase() === part.toLowerCase());
      return loose ? path.join(cur, loose, '...case-mismatch') : null;
    }
    cur = path.join(cur, hit);
  }
  return cur;
}

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const files = [
  ...walk(path.join(root, 'src')),
  path.join(root, 'index.html'),
  path.join(root, 'party-server.mjs'),
  path.join(root, 'table-server.mjs'),
  path.join(root, 'server.mjs'),
  path.join(root, 'api/party.js'),
  path.join(root, 'api/table.js'),
];

const importRe = /(?:from|import)\s+['"]([^'"]+)['"]|url\(\s*['"]?([^'")]+)['"]?\s*\)|href=['"]([^'"]+)['"]|src=['"]([^'"]+)['"]/g;

for (const file of files) {
  if (!fs.existsSync(file)) { problems.push(`missing ${path.relative(root, file)}`); continue; }
  const text = fs.readFileSync(file, 'utf8');
  let m;
  while ((m = importRe.exec(text))) {
    const spec = m[1] || m[2] || m[3] || m[4];
    if (!spec || spec.startsWith('http') || spec.startsWith('data:') || spec.startsWith('#') || spec.startsWith('node:')) continue;
    if (!spec.startsWith('.') && !spec.startsWith('/')) continue;
    const target = spec.startsWith('/') ? path.join(root, spec) : path.resolve(path.dirname(file), spec);
    const cleaned = target.split('?')[0].split('#')[0];
    const real = realCase(cleaned);
    if (!real) problems.push(`${path.relative(root, file)} -> ${spec} (missing)`);
    else if (real.includes('...case-mismatch')) problems.push(`${path.relative(root, file)} -> ${spec} (case ${real})`);
  }
}

const styles = path.join(root, 'config/styles.json');
if (!realCase(styles)) problems.push('config/styles.json missing for styles.js fs read');

const dist = path.join(root, 'dist');
if (fs.existsSync(dist)) {
  for (const file of walk(dist)) {
    const rel = path.relative(dist, file);
    if (/(^|\/)\.env|\/test\/|\/docs\/|party-server|vercel\.json|\.md$/i.test(rel)) {
      problems.push(`dist contains ${rel}`);
    }
  }
}

const vercel = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
const include = vercel.functions?.['api/party.js']?.includeFiles || '';
for (const need of ['src/**', 'party-server.mjs', 'config/**']) {
  if (!include.includes(need)) problems.push(`includeFiles missing ${need}`);
}
const tableInclude = vercel.functions?.['api/table.js']?.includeFiles || '';
for (const need of ['src/**', 'table-server.mjs', 'config/**']) {
  if (!tableInclude.includes(need)) problems.push(`table includeFiles missing ${need}`);
}

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('paths and bundle look consistent');
