import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as RPointerEvent } from 'react';

interface Hsv {
  h: number; // 0..360
  s: number; // 0..1
  v: number; // 0..1
}

export function hexToHsv(hex: string): Hsv {
  const r = parseInt(hex.slice(1, 3), 16) / 255,
    g = parseInt(hex.slice(3, 5), 16) / 255,
    b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b),
    d = max - Math.min(r, g, b);
  let h = 0;
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: max ? d / max : 0, v: max };
}

export function hsvToHex({ h, s, v }: Hsv): string {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255);
  };
  return '#' + [f(5), f(3), f(1)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Track a pointer drag over an element, reporting the position as 0..1 fractions. */
function useDrag(onMove: (fx: number, fy: number) => void) {
  return (e: RPointerEvent<HTMLElement>) => {
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const at = (ev: { clientX: number; clientY: number }) => {
      const r = el.getBoundingClientRect();
      onMove(clamp01((ev.clientX - r.left) / r.width), clamp01((ev.clientY - r.top) / r.height));
    };
    at(e);
    const move = (ev: PointerEvent) => at(ev);
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  };
}

/** Saturation/brightness square, hue and opacity sliders. */
export function ColorPicker({ color, opacity, onChange }: { color: string; opacity: number; onChange: (color: string, opacity: number) => void }) {
  const [hsv, setHsv] = useState(() => hexToHsv(color));
  // Keep our own hue while the colour is grey or black (it can't be read back from hex).
  const last = useRef(color);
  useEffect(() => {
    if (color !== last.current) {
      last.current = color;
      setHsv(hexToHsv(color));
    }
  }, [color]);

  const set = (next: Hsv, a = opacity) => {
    hsvRef.current = next;
    setHsv(next);
    const hex = hsvToHex(next);
    last.current = hex;
    onChange(hex, a);
  };
  const hsvRef = useRef(hsv);
  hsvRef.current = hsv;
  const sv = useDrag((fx, fy) => set({ ...hsvRef.current, s: fx, v: 1 - fy }));
  const hue = useDrag((fx) => set({ ...hsvRef.current, h: fx * 360 }));
  const alpha = useDrag((fx) => onChange(hsvToHex(hsvRef.current), Math.round(fx * 100) / 100));

  const pure = hsvToHex({ h: hsv.h, s: 1, v: 1 });
  const hex = hsvToHex(hsv);
  return (
    <div className="cp">
      <div className="cp-sv" style={{ background: pure }} onPointerDown={sv} role="slider" aria-label="Saturação e brilho" aria-valuenow={Math.round(hsv.s * 100)}>
        <div className="cp-sv-white" />
        <div className="cp-sv-black" />
        <span className="cp-knob" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: hex }} />
      </div>
      <div className="cp-bar cp-hue" onPointerDown={hue} role="slider" aria-label="Matiz" aria-valuenow={Math.round(hsv.h)}>
        <span className="cp-knob" style={{ left: `${(hsv.h / 360) * 100}%`, background: pure }} />
      </div>
      <div className="cp-bar cp-alpha" onPointerDown={alpha} role="slider" aria-label="Opacidade" aria-valuenow={Math.round(opacity * 100)}>
        <div className="cp-alpha-fill" style={{ background: `linear-gradient(to right, transparent, ${hex})` }} />
        <span className="cp-knob" style={{ left: `${opacity * 100}%` }} />
      </div>
    </div>
  );
}
