import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { IodNode } from '../doc/types';
import type { ExportFormat } from '../fileio';

export const r2 = (v: number) => Math.round(v * 100) / 100;
/** Number input with a draggable label (scrub) and Enter/blur commit. */
export function Num(props: {
  label: ReactNode;
  title: string;
  value: number | null;
  onCommit: (v: number, live?: boolean) => void;
  step?: number;
  min?: number;
  max?: number;
  suffix?: string;
  scale?: number; // display = value * scale
}) {
  const { label, title, value, onCommit, step = 1, min = -1e9, max = 1e9, suffix = '', scale = 1 } = props;
  const shown = value == null ? '' : String(r2(value * scale)) + suffix;
  const [text, setText] = useState(shown);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(shown);
  }, [shown]);
  const commit = (raw: string) => {
    const v = parseFloat(raw.replace(',', '.').replace(/[^\d.+-]/g, ''));
    if (Number.isFinite(v)) onCommit(Math.min(max, Math.max(min, v / scale)));
    else setText(shown);
  };
  const scrub = (e: React.PointerEvent) => {
    if (value == null) return;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const x0 = e.clientX,
      v0 = value * scale;
    const move = (ev: PointerEvent) => {
      const v = v0 + Math.round((ev.clientX - x0) / 2) * step * (ev.shiftKey ? 10 : 1);
      onCommit(Math.min(max, Math.max(min, v / scale)), true);
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  };
  return (
    <label className="num" title={title}>
      <span className="num-label" onPointerDown={scrub}>
        {label}
      </span>
      <input
        value={text}
        placeholder={value == null ? 'Misto' : ''}
        aria-label={title}
        onFocus={(e) => {
          focused.current = true;
          e.target.select();
        }}
        onChange={(e) => setText(e.target.value)}
        onBlur={(e) => {
          focused.current = false;
          commit(e.target.value);
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') {
            setText(shown);
            (e.target as HTMLInputElement).blur();
          }
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            if (value == null) return;
            const d = (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1);
            onCommit(Math.min(max, Math.max(min, (value * scale + d) / scale)));
          }
        }}
      />
    </label>
  );
}

export function HexInput({ value, onCommit }: { value: string; onCommit: (v: string) => void }) {
  const [t, setT] = useState(value.slice(1).toUpperCase());
  useEffect(() => setT(value.slice(1).toUpperCase()), [value]);
  return (
    <input
      className="hex"
      value={t}
      aria-label="Cor em hexadecimal"
      onChange={(e) => setT(e.target.value)}
      onFocus={(e) => e.target.select()}
      onBlur={() => {
        let v = t.trim().replace(/^#/, '');
        if (/^[0-9a-f]{3}$/i.test(v)) v = [...v].map((c) => c + c).join('');
        if (/^[0-9a-f]{6}$/i.test(v)) onCommit('#' + v.toLowerCase());
        else setT(value.slice(1).toUpperCase());
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
      }}
    />
  );
}


/** The value shared by every node, or null when they differ ("Misto"). */
export function common<T>(nodes: IodNode[], get: (n: IodNode) => T): T | null {
  if (!nodes.length) return null;
  const v = get(nodes[0]);
  return nodes.every((n) => JSON.stringify(get(n)) === JSON.stringify(v)) ? v : null;
}

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="rp-section">
      <header className="rp-head">
        <span>{title}</span>
        {action}
      </header>
      {children}
    </section>
  );
}


/** Scale, format and the export button. */
export function ExportRow(p: { scale: number; setScale: (v: number) => void; fmt: ExportFormat; setFmt: (v: ExportFormat) => void; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <>
      <div className="grid2">
        <select aria-label="Escala" value={p.scale} onChange={(e) => p.setScale(+e.target.value)}>
          {[0.5, 1, 2, 3, 4].map((s) => (
            <option key={s} value={s}>
              {s}x
            </option>
          ))}
        </select>
        <select aria-label="Formato" value={p.fmt} onChange={(e) => p.setFmt(e.target.value as ExportFormat)}>
          <option value="png">PNG</option>
          <option value="jpg">JPG</option>
          <option value="webp">WEBP</option>
          <option value="svg">SVG</option>
          <option value="pdf">PDF</option>
        </select>
      </div>
      <button className="wide" disabled={p.disabled} onClick={p.onClick}>
        {p.label}
      </button>
    </>
  );
}
