// Build demo statis CreyativePay (aplikasi asli + SQLite di browser).
// Pakai: node demo/build.mjs <folder-output>   (butuh esbuild & sql.js terpasang, lihat demo/README.md)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const OUT = path.resolve(process.argv[2] || path.join(HERE, 'dist'));
const MODS = process.env.DEMO_NODE_MODULES || path.join(ROOT, 'node_modules');
const require = createRequire(path.join(MODS, 'x.js'));
const esbuild = require('esbuild');

const patchApp = (src) => {
  const rep = (from, to) => { if (!src.includes(from)) throw new Error('Patch gagal: ' + from); src = src.split(from).join(to); };
  rep('r = await fetch(url, opt)', 'r = await window.__demoFetch(url, opt)');
  rep("location.href = '/login'", 'window.__demoLogout()');
  src = src.replace(/\blocalStorage\./g, 'window.__ls.').replace(/\bsessionStorage\./g, 'window.__ss.');
  return src + '\nwindow.__cpay = { openModal, toast };\n';
};

const plugin = {
  name: 'demo',
  setup(b) {
    b.onResolve({ filter: /^node:sqlite$/ }, () => ({ path: path.join(HERE, 'sqlite-shim.js') }));
    b.onResolve({ filter: /^(node:)?(fs|path|crypto)$/ }, () => ({ path: path.join(HERE, 'node-stubs.js') }));
    b.onResolve({ filter: /config\.js$/ }, (a) => (path.resolve(a.resolveDir, a.path) === path.join(ROOT, 'server', 'config.js') ? { path: path.join(HERE, 'config.js') } : undefined));
    b.onLoad({ filter: /public[\\/]daftar\.js$/ }, (a) => ({ contents: 'export default function runDaftar(fetch) {\n' + fs.readFileSync(a.path, 'utf8') + '\n}\n', loader: 'js' }));
    b.onLoad({ filter: /public[\\/]app\.js$/ }, (a) => ({ contents: patchApp(fs.readFileSync(a.path, 'utf8')), loader: 'js' }));
  },
};

fs.mkdirSync(OUT, { recursive: true });
await esbuild.build({
  entryPoints: [path.join(HERE, 'boot.js')], bundle: true, format: 'iife', platform: 'browser', target: 'es2020',
  minify: true, legalComments: 'none', outfile: path.join(OUT, 'app.bundle.js'), nodePaths: [MODS],
  loader: { '.css': 'text' }, plugins: [plugin], logLevel: 'warning',
});

const css = fs.readFileSync(path.join(ROOT, 'public/app.css'), 'utf8') + `
/* --- khusus demo --- */
.demo-pill{display:flex;align-items:center;gap:8px;margin-left:10px;padding:2px 4px 2px 10px;border-radius:999px;font-size:12px;background:linear-gradient(135deg,rgba(69,180,229,.22),rgba(106,171,61,.22));border:1px solid rgba(69,180,229,.35)}
.demo-pill .btn{min-height:0;padding:3px 10px}
@media (max-width:760px){.demo-pill span{display:none}.demo-pill{padding:2px}}
.demo-note{margin:0 0 10px;font-size:13px;opacity:.8}
.demo-print-body{background:rgba(120,140,160,.12);border-radius:12px;padding:10px}
.demo-print-frame{display:block;width:100%;height:70vh;border:0;border-radius:8px;background:#fff}
.demo-daftar{position:fixed;inset:0;z-index:150;overflow:auto;background:var(--bg,#eef6fb);background-image:radial-gradient(circle at 15% 10%,rgba(69,180,229,.25),transparent 45%),radial-gradient(circle at 85% 80%,rgba(106,171,61,.22),transparent 45%)}
.demo-daftar-bar{position:sticky;top:0;z-index:2;display:flex;gap:10px;align-items:center;justify-content:space-between;padding:8px 14px;font-size:13px;background:rgba(255,255,255,.75);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border-bottom:1px solid rgba(30,78,121,.12)}
@media (prefers-color-scheme:dark){.demo-daftar{background-color:#0e1a24}.demo-daftar-bar{background:rgba(14,26,36,.8)}}
.demo-daftar .reg-wrap{min-height:auto}
body.demo-noscroll{overflow:hidden}
.demo-daftar ~ .modal-backdrop{z-index:200}
#demo-loading{position:fixed;inset:0;display:grid;place-items:center;z-index:999;background:linear-gradient(135deg,#e9f6fd,#eef7e8);font:600 15px -apple-system,"Segoe UI",Roboto,sans-serif;color:#1e4e79}
@media (prefers-color-scheme:dark){#demo-loading{background:#0e1a24;color:#cfe6f5}}
#demo-loading .sp{width:34px;height:34px;margin:0 auto 12px;border-radius:50%;border:3px solid rgba(69,180,229,.25);border-top-color:#45b4e5;animation:dspin .8s linear infinite}
@keyframes dspin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){#demo-loading .sp{animation:none}}
`;
fs.writeFileSync(path.join(OUT, 'app.css'), css);

const icon = 'data:image/svg+xml;base64,' + fs.readFileSync(path.join(ROOT, 'public/assets/icon.svg')).toString('base64');
let shell = fs.readFileSync(path.join(ROOT, 'public/app.html'), 'utf8')
  .replace('<title>CreyativePay</title>', '<title>CreyativePay Demo</title>')
  .replace('href="/assets/icon.svg"', `href="${icon}"`)
  .replace('href="/app.css"', 'href="app.css"')
  .replace('<script src="/app.js" type="module"></script>',
    '<div id="demo-loading"><div><div class="sp"></div>Menyiapkan CreyativePay…</div></div>\n<script src="app.bundle.js"></script>');
fs.writeFileSync(path.join(OUT, 'index.html'), shell);
for (const f of fs.readdirSync(OUT)) console.log(f, fs.statSync(path.join(OUT, f)).size);
