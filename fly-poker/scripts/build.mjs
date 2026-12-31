/**
 * Build dist/ for Vercel. Browser code is bundled into a few hashed files, with three.js and anime.js included,
 * so the page needs far fewer requests and no CDN. Party server code stays in api/ and runs from src/.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.dirname(fileURLToPath(new URL('../package.json', import.meta.url)));
const dist = path.join(root, 'dist');
const src = path.join(root, 'src');

const KEEP = ['favicon.png', 'favicon.svg', 'preview.jpg'];
/** src/ files the page fetches by URL. The scripts themselves are in the bundle. */
const FETCHED = /\.(css|woff2|glb|json|bin|png|jpg|svg|webp|mp3|ogg|wav|txt)$/;
const CREDITS = 'assets/brain/CREDITS.md';
const ANIME = /^https:\/\/cdn\.jsdelivr\.net\/npm\/animejs@([\d.]+)\//;

function copy(from, to, keep = () => true) {
  if (fs.statSync(from).isDirectory()) {
    for (const name of fs.readdirSync(from)) {
      if (!name.startsWith('.')) copy(path.join(from, name), path.join(to, name), keep);
    }
    return;
  }
  if (!keep(from)) return;
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
}

function swap(text, find, replacement, what) {
  const next = text.replace(find, replacement);
  if (next === text) throw new Error(`build: ${what} not found`);
  return next;
}

const installed = (name) => JSON.parse(fs.readFileSync(path.join(root, 'node_modules', name, 'package.json'), 'utf8')).version;

const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const pinned = /npm\/three@([\d.]+)\//.exec(html)?.[1];
if (pinned !== installed('three')) throw new Error(`build: index.html uses three ${pinned}, but ${installed('three')} is installed`);

/** Files keep their own URL after bundling, so `new URL(x, import.meta.url)` still finds the asset next to the source. */
const browserSource = {
  name: 'browser-source',
  setup(b) {
    b.onResolve({ filter: ANIME }, ({ path: url }) => {
      const wanted = ANIME.exec(url)[1];
      if (wanted !== installed('animejs')) throw new Error(`source uses animejs ${wanted}, but ${installed('animejs')} is installed`);
      return { path: path.join(root, 'node_modules/animejs', url.replace(ANIME, '')) };
    });
    b.onLoad({ filter: /\.js$/ }, ({ path: file }) => {
      if (!file.startsWith(src + path.sep)) return null;
      const rel = path.relative(root, file).split(path.sep).join('/');
      const contents = fs.readFileSync(file, 'utf8')
        .replaceAll('import.meta.url', `new URL(${JSON.stringify(rel)}, globalThis.document?.baseURI).href`)
        .replaceAll('CREDITS.md', 'CREDITS.txt');
      return { contents, loader: 'js' };
    });
  },
};

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });

const result = await build({
  absWorkingDir: root,
  entryPoints: { main: 'src/main.js' },
  outdir: 'dist/js',
  entryNames: '[name]-[hash]',
  chunkNames: '[name]-[hash]',
  bundle: true,
  splitting: true,
  format: 'esm',
  target: 'es2022',
  minify: true,
  legalComments: 'eof',
  metafile: true,
  external: ['node:*'],
  plugins: [browserSource],
  logLevel: 'warning',
});

const outputs = Object.entries(result.metafile.outputs);
const entry = outputs.find(([, out]) => out.entryPoint === 'src/main.js');
const url = (file) => `./${path.relative('dist', file).split(path.sep).join('/')}`;
/** Everything the entry needs before it can run, so the browser fetches it all at once. */
const eager = new Set();
(function follow(file) {
  if (eager.has(file)) return;
  eager.add(file);
  for (const dep of result.metafile.outputs[file]?.imports || []) if (dep.kind === 'import-statement' && !dep.external) follow(dep.path);
})(entry[0]);
eager.delete(entry[0]);
const preload = [...eager].map((file) => `  <link rel="modulepreload" href="${url(file)}" />\n`).join('');

let page = swap(html, /\s*<script type="importmap">[\s\S]*?<\/script>/, '', 'the import map');
page = swap(page, './src/main.js', url(entry[0]), 'the main script');
page = swap(page, '</head>', `${preload}</head>`, '</head>');
fs.writeFileSync(path.join(dist, 'index.html'), page);

for (const name of KEEP) copy(path.join(root, name), path.join(dist, name));
copy(src, path.join(dist, 'src'), (file) => FETCHED.test(file));
for (const name of ['assets', 'config']) copy(path.join(root, name), path.join(dist, name), (file) => !file.endsWith('.md'));
copy(path.join(root, CREDITS), path.join(dist, CREDITS.replace('.md', '.txt')));

const kb = Math.round(outputs.reduce((sum, [, out]) => sum + out.bytes, 0) / 1024);
console.log(`built ${dist} (${outputs.length} scripts, ${kb} KB before compression)`);
