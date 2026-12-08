// Plugins that ship with IOD, written against the plugin API. They also serve
// as examples: duplicate one to read or change it.
import { PluginDef } from './host';

const numerar = `// Renomeia a seleção em ordem de leitura: de cima para baixo, da esquerda para a direita.
const sel = await iod.selection();
if (!sel.length) return iod.close('Selecione as camadas a numerar.');
const base = sel[0].name.replace(/\\s*\\d+$/, '') || 'Item';
const ordered = [...sel].sort((a, b) => (Math.abs(a.y - b.y) > 4 ? a.y - b.y : a.x - b.x));
for (const [i, n] of ordered.entries()) await iod.update(n.id, { name: base + ' ' + (i + 1) });
iod.close(ordered.length + ' camadas renomeadas');
`;

const grade = `// Arruma a seleção numa grade com 16 px entre as camadas, na ordem de leitura.
const sel = await iod.selection();
if (sel.length < 2) return iod.close('Selecione pelo menos duas camadas.');
const gap = 16;
const cols = Math.ceil(Math.sqrt(sel.length));
const ordered = [...sel].sort((a, b) => (Math.abs(a.y - b.y) > 4 ? a.y - b.y : a.x - b.x));
const left = Math.min(...sel.map((n) => n.x));
const top = Math.min(...sel.map((n) => n.y));
const colW = Math.max(...sel.map((n) => n.w));
const rowH = Math.max(...sel.map((n) => n.h));
for (const [i, n] of ordered.entries()) {
  await iod.update(n.id, { x: left + (i % cols) * (colW + gap), y: top + Math.floor(i / cols) * (rowH + gap) });
}
iod.close('Grade de ' + cols + ' colunas');
`;

const paleta = `// Gera tons de uma cor, do claro ao escuro, num frame novo.
await iod.ui.show(\`
  <label style="display:flex;gap:8px;align-items:center;margin-bottom:10px">
    Cor base <input id="cor" type="color" value="#14b8a6">
  </label>
  <label style="display:flex;gap:8px;align-items:center;margin-bottom:14px">
    Tons <input id="tons" type="number" min="3" max="12" value="7" style="width:60px">
  </label>
  <button id="gerar" style="width:100%;height:30px">Gerar paleta</button>
  <script>
    document.getElementById('gerar').onclick = () =>
      iod.post({ cor: document.getElementById('cor').value, tons: +document.getElementById('tons').value });
  <\\/script>
\`, { width: 240, height: 150, title: 'Paleta de cores' });

const hex = (r, g, b) => '#' + [r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');
const mix = (c, alvo, t) => [0, 1, 2].map((i) => c[i] + (alvo[i] - c[i]) * t);

iod.ui.onMessage(async ({ cor, tons }) => {
  const n = Math.min(12, Math.max(3, Math.round(tons) || 7));
  const c = [1, 3, 5].map((i) => parseInt(cor.slice(i, i + 2), 16));
  const page = await iod.page();
  const frame = await iod.create('FRAME', { name: 'Paleta ' + cor, w: n * 72 + 16, h: 104, x: 0, y: -160, fills: '#ffffff', cornerRadius: 12 });
  for (let i = 0; i < n; i++) {
    // Do mais claro (misturado com branco) ao mais escuro (misturado com preto).
    const t = i / (n - 1) * 2 - 1;
    const rgb = t < 0 ? mix(c, [255, 255, 255], -t * 0.85) : mix(c, [0, 0, 0], t * 0.7);
    const cell = hex(...rgb);
    await iod.create('RECTANGLE', { name: cell, x: 16 + i * 72, y: 16, w: 56, h: 56, cornerRadius: 8, fills: cell }, frame);
    await iod.create('TEXT', { text: cell, x: 16 + i * 72, y: 78, fontSize: 10, fills: '#374151' }, frame);
  }
  await iod.select([frame]);
  iod.notify('Paleta criada em ' + page.name);
});
`;

export const BUILTIN_PLUGINS: PluginDef[] = [
  { id: 'builtin:numerar', name: 'Numerar camadas', code: numerar, builtin: true },
  { id: 'builtin:grade', name: 'Organizar em grade', code: grade, builtin: true },
  { id: 'builtin:paleta', name: 'Paleta de cores', code: paleta, builtin: true },
];
