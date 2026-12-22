// Bundles web/ into site/ and pins every asset with a Subresource Integrity hash.
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { existsSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

rmSync('site', { recursive: true, force: true });
mkdirSync('site/assets', { recursive: true });
await build({ entryPoints: ['web/main.js'], bundle: true, minify: true, format: 'esm', target: 'es2022', outfile: 'site/assets/app.js', platform: 'browser', define: { global: 'globalThis' }, legalComments: 'none' });
cpSync('web/app.css', 'site/assets/app.css');
if (existsSync('web/photos')) cpSync('web/photos', 'site/photos', { recursive: true });
const sri = (f) => 'sha384-' + createHash('sha384').update(readFileSync(f)).digest('base64');
const html = readFileSync('web/index.template.html', 'utf8')
  .replace('<!--SRI_CSS-->', `<link rel="stylesheet" href="/assets/app.css" integrity="${sri('site/assets/app.css')}" crossorigin="anonymous">`)
  .replace('<!--SRI_JS-->', `<script type="module" src="/assets/app.js" integrity="${sri('site/assets/app.js')}" crossorigin="anonymous"></script>`);
writeFileSync('site/index.html', html);
console.log('site built with SRI');
