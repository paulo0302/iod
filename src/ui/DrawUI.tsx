// Draw mode: the pencil's brush bar, and the brush and width-profile controls of a
// stroke in the properties panel.
import { BrushType, IodNode } from '../doc/types';
import { WIDTH_PROFILES, profileName } from '../render/brush';
import { HexInput, Num, common } from './fields';
import { useEditor } from './hooks';

export const BRUSH_LABEL: Record<BrushType, string> = {
  NONE: 'Liso',
  ROUGH: 'Áspero',
  CALLIGRAPHY: 'Caligrafia',
  SCATTER: 'Pontilhado',
};
const BRUSH_LIST = Object.keys(BRUSH_LABEL) as BrushType[];

/** A tiny preview of a brush, drawn as the canvas draws it. */
function BrushGlyph({ brush }: { brush: BrushType }) {
  const wave = 'M2 11C6 3 10 3 14 8S22 13 26 5';
  return (
    <svg width="28" height="16" viewBox="0 0 28 16" aria-hidden="true">
      {brush === 'SCATTER' ? (
        [3, 7, 11, 15, 19, 23].map((x, i) => <circle key={x} cx={x + 1} cy={[10, 6, 5, 8, 10, 6][i]} r={1.6} fill="currentColor" />)
      ) : (
        <path d={wave} fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth={brush === 'CALLIGRAPHY' ? 3 : 2} strokeDasharray={brush === 'ROUGH' ? '3 1 1 1' : undefined} />
      )}
    </svg>
  );
}

function ProfileSelect({ value, onPick }: { value: number[] | null; onPick: (w: number[]) => void }) {
  const name = value ? profileName(value) : null;
  return (
    <select aria-label="Perfil de largura" title="Perfil de largura" value={name ?? (value ? 'CUSTOM' : '')} onChange={(e) => onPick(WIDTH_PROFILES.find(([k]) => k === e.target.value)![2])}>
      {!value && <option value="">Misto</option>}
      {value && !name && <option value="CUSTOM">Personalizado (pressão)</option>}
      {WIDTH_PROFILES.map(([k, label]) => (
        <option key={k} value={k}>
          {label}
        </option>
      ))}
    </select>
  );
}

/** Settings of new pencil strokes, shown while the pencil is the tool. */
export function DrawBar() {
  const ed = useEditor();
  const d = ed.draw;
  return (
    <div className="draw-bar" role="toolbar" aria-label="Desenho">
      <div className="seg icons" role="group" aria-label="Pincel">
        {BRUSH_LIST.map((b) => (
          <button key={b} className={d.brush === b ? 'on' : ''} title={BRUSH_LABEL[b]} aria-label={BRUSH_LABEL[b]} aria-pressed={d.brush === b} onClick={() => ed.setDraw({ brush: b })}>
            <BrushGlyph brush={b} />
          </button>
        ))}
      </div>
      <ProfileSelect value={d.profile} onPick={(profile) => ed.setDraw({ profile })} />
      <div className="draw-weight">
        <Num label="≡" title="Espessura" value={d.weight} min={0.1} max={500} onCommit={(weight) => ed.setDraw({ weight })} />
      </div>
      <label className="draw-color" title="Cor">
        <input type="color" aria-label="Cor do traço" value={d.color} onChange={(e) => ed.setDraw({ color: e.target.value })} />
        <HexInput value={d.color} onCommit={(color) => ed.setDraw({ color })} />
      </label>
      <label className="check" title="Com caneta (stylus), a pressão muda a largura do traço">
        <input type="checkbox" checked={d.pressure} onChange={(e) => ed.setDraw({ pressure: e.target.checked })} />
        Pressão
      </label>
    </div>
  );
}

/** Brush and width profile of the selected vectors and lines. */
export function StrokeBrushRow({ nodes }: { nodes: IodNode[] }) {
  const ed = useEditor();
  if (!nodes.length || !nodes.every((n) => n.type === 'VECTOR' || n.type === 'LINE')) return null;
  const brush = common(nodes, (n) => n.brush);
  return (
    <div className="rp-sub grid2">
      <select aria-label="Pincel" title="Pincel" value={brush ?? ''} onChange={(e) => ed.updateSelection(() => ({ brush: e.target.value as BrushType }))}>
        {brush == null && <option value="">Misto</option>}
        {BRUSH_LIST.map((b) => (
          <option key={b} value={b}>
            Pincel: {BRUSH_LABEL[b]}
          </option>
        ))}
      </select>
      <ProfileSelect value={common(nodes, (n) => n.strokeWidths)} onPick={(strokeWidths) => ed.updateSelection(() => ({ strokeWidths }))} />
    </div>
  );
}
