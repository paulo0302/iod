// Builds the plugin into build/: code.js (Figma's sandbox) and ui.html (the panel).
// `node build.mjs --probe` also writes build/probe.js, the converter alone as a
// global (IodFigma.exportToIod), for running it in a Figma file without the panel.
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'rolldown';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, 'build');
mkdirSync(out, { recursive: true });
const common = { platform: 'browser', transform: { target: 'es2017' } };
await build({ ...common, input: join(here, 'src/code.ts'), output: { file: join(out, 'code.js'), format: 'iife', minify: true } });
if (process.argv.includes('--probe'))
  await build({ ...common, input: join(here, 'src/convert.ts'), output: { file: join(out, 'probe.js'), format: 'iife', name: 'IodFigma', minify: true } });
copyFileSync(join(here, 'src/ui.html'), join(out, 'ui.html'));
console.log('Plugin pronto em', out);
