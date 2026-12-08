import { useRef, useState } from 'react';
import type { PointerEvent as RPointerEvent } from 'react';
import { ColorStop, Paint, PaintType, gradient, isGradient } from '../doc/types';
import { ColorPicker } from './ColorPicker';
import { HexInput, Num } from './fields';
import { Icon } from './icons';
import { Popover } from './Popover';

const TYPE_NAME: Record<PaintType, string> = { SOLID: 'Sólido', GRADIENT_LINEAR: 'Linear', GRADIENT_RADIAL: 'Radial', IMAGE: 'Imagem' };
export const paintName = (p: Paint) => TYPE_NAME[p.type];

/** CSS for a swatch (checkerboard shows through transparency). */
export function swatchCss(p: Paint, images: Record<string, string>): string {
  const checker = 'repeating-conic-gradient(#c8c8c8 0 25%, #fff 0 50%) 0 0 / 8px 8px';
  if (p.type === 'IMAGE') {
    const url = p.imageRef ? images[p.imageRef] : undefined;
    // Videos have no CSS picture: a dark swatch with a play sign.
    if (url?.startsWith('data:video/')) return `center / 60% no-repeat url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M3 2l5 3-5 3z" fill="white"/></svg>')}"), #333`;
    return url ? `center / cover no-repeat url("${url}")` : '#888';
  }
  if (p.type === 'SOLID') return `linear-gradient(${rgbaCss(p.color, p.opacity)}, ${rgbaCss(p.color, p.opacity)}), ${checker}`;
  const stops = (p.stops ?? []).map((s) => `${rgbaCss(s.color, s.opacity * p.opacity)} ${s.pos * 100}%`).join(', ');
  return `${p.type === 'GRADIENT_RADIAL' ? 'radial-gradient(circle' : 'linear-gradient(to right'}, ${stops}), ${checker}`;
}
function rgbaCss(hex: string, a: number) {
  return `rgba(${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)},${a})`;
}

/** Change a paint's type, keeping its colours. */
export function convertPaint(p: Paint, t: PaintType): Paint {
  if (t === p.type) return p;
  const base = { opacity: p.opacity, visible: p.visible };
  if (t === 'SOLID') return { type: 'SOLID', color: p.stops?.[0]?.color ?? p.color, ...base };
  if (t === 'GRADIENT_LINEAR' || t === 'GRADIENT_RADIAL') {
    const fresh = gradient(t, p.color);
    return isGradient(p) ? { ...p, type: t, handles: fresh.handles } : { ...fresh, ...base };
  }
  return p;
}

const mixHex = (a: string, b: string, t: number) =>
  '#' +
  [1, 3, 5]
    .map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0'))
    .join('');

/** The gradient's colour at `pos` (for a new stop). */
function colorAt(stops: ColorStop[], pos: number): ColorStop {
  const after = stops.findIndex((s) => s.pos >= pos);
  if (after <= 0) return { ...stops[after < 0 ? stops.length - 1 : 0], pos };
  const a = stops[after - 1],
    b = stops[after];
  const t = b.pos === a.pos ? 0 : (pos - a.pos) / (b.pos - a.pos);
  return { pos, color: mixHex(a.color, b.color, t), opacity: a.opacity + (b.opacity - a.opacity) * t };
}

/** The colour popover for one fill or stroke: type, gradient stops and the picker. */
export function PaintPopover(props: { anchor: HTMLElement; paint: Paint; images: Record<string, string>; onChange: (p: Paint) => void; onClose: () => void; children?: React.ReactNode }) {
  const { paint: p, onChange } = props;
  const [sel, setSel] = useState(0);
  const bar = useRef<HTMLDivElement>(null);
  const stops = p.stops ?? [];
  const cur = Math.min(sel, Math.max(0, stops.length - 1));

  /** Write stops back sorted, keeping the colour swatch in step; returns where `track` ended up. */
  const writeStops = (next: ColorStop[], track = cur) => {
    const tagged = next.map((s, i) => ({ s, i }));
    tagged.sort((a, b) => a.s.pos - b.s.pos);
    const sorted = tagged.map((t) => t.s);
    onChange({ ...p, stops: sorted, color: sorted[0].color });
    const at = tagged.findIndex((t) => t.i === track);
    setSel(at);
    return at;
  };

  const stopDown = (e: RPointerEvent, i: number) => {
    e.stopPropagation();
    const el = bar.current!;
    el.setPointerCapture(e.pointerId);
    let index = i;
    let list = stops.map((s) => ({ ...s }));
    setSel(i);
    const move = (ev: PointerEvent) => {
      const r = el.getBoundingClientRect();
      list = list.map((s, j) => (j === index ? { ...s, pos: Math.round(Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)) * 1000) / 1000 } : s));
      index = writeStops(list, index);
      list = [...list].sort((a, b) => a.pos - b.pos);
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  };
  const barDown = (e: RPointerEvent) => {
    const r = bar.current!.getBoundingClientRect();
    const pos = Math.round(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * 1000) / 1000;
    writeStops([...stops, colorAt(stops, pos)], stops.length);
  };
  const removeStop = () => {
    if (stops.length <= 2) return;
    const next = stops.filter((_, j) => j !== cur);
    onChange({ ...p, stops: next, color: next[0].color });
    setSel(Math.max(0, cur - 1));
  };

  const stop = stops[cur];
  const color = isGradient(p) ? stop?.color ?? p.color : p.color;
  const alpha = isGradient(p) ? stop?.opacity ?? 1 : p.opacity;
  const setColor = (c: string, a: number) => {
    if (!isGradient(p)) return onChange({ ...p, color: c, opacity: a });
    writeStops(stops.map((s, j) => (j === cur ? { ...s, color: c, opacity: a } : s)));
  };

  return (
    <Popover
      anchor={props.anchor}
      onClose={props.onClose}
      title={
        <span className="seg pp-types" role="group" aria-label="Tipo de pintura">
          {(p.type === 'IMAGE' ? (['IMAGE'] as PaintType[]) : (['SOLID', 'GRADIENT_LINEAR', 'GRADIENT_RADIAL'] as PaintType[])).map((t) => (
            <button key={t} className={p.type === t ? 'on' : ''} onClick={() => onChange(convertPaint(p, t))}>
              {TYPE_NAME[t]}
            </button>
          ))}
        </span>
      }
    >
      {p.type === 'IMAGE' ? (
        props.children
      ) : (
        <>
          {isGradient(p) && (
            <div className="pp-stops">
              <div
                ref={bar}
                className="pp-bar"
                style={{ background: swatchCss({ ...p, type: 'GRADIENT_LINEAR' }, props.images) }}
                onPointerDown={barDown}
                title="Clique para adicionar uma cor"
              >
                {stops.map((s, i) => (
                  <button
                    key={i}
                    className={'pp-stop' + (i === cur ? ' on' : '')}
                    style={{ left: `${s.pos * 100}%`, background: rgbaCss(s.color, 1) }}
                    aria-label={`Cor ${i + 1} em ${Math.round(s.pos * 100)}%`}
                    onPointerDown={(e) => stopDown(e, i)}
                    onKeyDown={(e) => (e.key === 'Delete' || e.key === 'Backspace') && removeStop()}
                  />
                ))}
              </div>
              <div className="pp-stop-row">
                <Num label="" title="Posição da cor" value={stop?.pos ?? 0} scale={100} suffix="%" min={0} max={1} onCommit={(v) => writeStops(stops.map((s, j) => (j === cur ? { ...s, pos: v } : s)))} />
                <button className="icon-btn" aria-label="Remover cor do gradiente" title="Remover cor (Delete)" disabled={stops.length <= 2} onClick={removeStop}>
                  <Icon.minus />
                </button>
              </div>
            </div>
          )}
          <ColorPicker color={color} opacity={alpha} onChange={setColor} />
          <div className="pp-row">
            <HexInput value={color} onCommit={(c) => setColor(c, alpha)} />
            <Num label="" title="Opacidade" value={alpha} scale={100} suffix="%" min={0} max={1} onCommit={(v) => setColor(color, v)} />
          </div>
        </>
      )}
    </Popover>
  );
}
