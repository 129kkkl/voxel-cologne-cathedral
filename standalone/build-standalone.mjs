import { build } from 'esbuild';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, '..');
const buildDir = path.join(here, '.build');
const bundlePath = path.join(buildDir, 'cologne-cathedral.bundle.js');
const outputPath = path.resolve(projectRoot, '..', '科隆大教堂_体素黄昏_离线版.html');

await fs.mkdir(buildDir, { recursive: true });

await build({
  entryPoints: [path.join(projectRoot, 'src', 'main.js')],
  outfile: bundlePath,
  bundle: true,
  minify: true,
  format: 'iife',
  platform: 'browser',
  target: ['es2020'],
  charset: 'utf8',
  legalComments: 'none',
  define: { 'process.env.NODE_ENV': '"production"' },
});

const css = await fs.readFile(path.join(projectRoot, 'src', 'styles.css'), 'utf8');
const js = await fs.readFile(bundlePath, 'utf8');
const template = await fs.readFile(path.join(here, 'template.html'), 'utf8');

if (!template.includes('/*__INLINE_CSS__*/') || !template.includes('/*__INLINE_JS__*/')) {
  throw new Error('Standalone template placeholders are missing.');
}

const safeCss = css.replace(/<\/style/gi, '<\\/style');
const safeJs = js.replace(/<\/script/gi, '<\\/script');
const html = template
  .replace('/*__INLINE_CSS__*/', () => safeCss)
  .replace('/*__INLINE_JS__*/', () => safeJs);

await fs.writeFile(outputPath, html, 'utf8');
const stat = await fs.stat(outputPath);

console.log(JSON.stringify({ output: outputPath, bytes: stat.size }));
