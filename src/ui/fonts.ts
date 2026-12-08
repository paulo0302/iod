// The fonts installed on this computer, for the font picker.
import { useSyncExternalStore } from 'react';
import { FONT_STACK } from '../doc/types';
import { resetTextCache } from '../render/text';

/** Common families checked when the system list is not available. */
const COMMON = [
  'Arial', 'Arial Black', 'Bahnschrift', 'Calibri', 'Cambria', 'Candara', 'Century Gothic', 'Comic Sans MS', 'Consolas', 'Constantia', 'Corbel',
  'Courier New', 'Ebrima', 'Franklin Gothic Medium', 'Gabriola', 'Gadugi', 'Garamond', 'Georgia', 'Helvetica', 'Helvetica Neue', 'Impact',
  'Ink Free', 'Lucida Console', 'Lucida Sans Unicode', 'Malgun Gothic', 'Microsoft Sans Serif', 'MV Boli', 'Palatino Linotype', 'Segoe Print',
  'Segoe Script', 'Segoe UI', 'Segoe UI Variable', 'SimSun', 'Sitka', 'Sylfaen', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana',
  'Avenir', 'Avenir Next', 'Futura', 'Gill Sans', 'Menlo', 'Monaco', 'Optima', 'SF Pro', 'SF Pro Display', 'SF Pro Text', 'SF Mono',
  'Roboto', 'Roboto Mono', 'Open Sans', 'Lato', 'Montserrat', 'Poppins', 'Source Sans Pro', 'Source Code Pro', 'Noto Sans', 'Noto Serif',
  'Ubuntu', 'DejaVu Sans', 'Liberation Sans', 'Fira Sans', 'Fira Code', 'JetBrains Mono', 'Cascadia Code', 'Cascadia Mono', 'IBM Plex Sans',
  'Playfair Display', 'Merriweather', 'Raleway', 'Nunito', 'Work Sans', 'DM Sans', 'Manrope', 'Space Grotesk', 'Rubik', 'Karla',
];

const probe = document.createElement('canvas').getContext('2d')!;
/** Is a family installed? (It changes the width of a sample against both generic fallbacks.) */
function installed(f: string) {
  const sample = 'mmmmmmmmmmlli WQ@#0123';
  return ['monospace', 'serif'].some((g) => {
    probe.font = `72px ${g}`;
    const a = probe.measureText(sample).width;
    probe.font = `72px "${f}", ${g}`;
    return probe.measureText(sample).width !== a;
  });
}

let fonts: string[] = Object.keys(FONT_STACK);
let full = false;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

/** Load the list (asking the system for every installed family when it allows it). */
export function loadFonts(): Promise<void> {
  if (full) return Promise.resolve();
  if (loading) return loading;
  loading = (async () => {
    const names = new Set(fonts);
    let gotSystem = false;
    try {
      const q = (window as unknown as { queryLocalFonts?: () => Promise<{ family: string }[]> }).queryLocalFonts;
      if (q) {
        for (const f of await q.call(window)) names.add(f.family);
        gotSystem = true;
      }
    } catch {
      // Not allowed or not supported: the common list below still works.
    }
    for (const f of COMMON) if (!names.has(f) && installed(f)) names.add(f);
    fonts = [...names].sort((a, b) => a.localeCompare(b));
    // Without the system list (no permission yet), a later click asks again.
    full = gotSystem;
    resetTextCache();
    listeners.forEach((l) => l());
  })().finally(() => (loading = null));
  return loading;
}

export function useFonts(): string[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => fonts,
  );
}
