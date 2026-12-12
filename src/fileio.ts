import { parentMatrix, visualBounds, worldBounds } from './doc/geom';
import { DocStore } from './doc/store';
import { IodDocument, parseDocument } from './doc/types';
import { loadImage } from './render/images';
import { drawChildren, drawNode } from './render/renderer';

export const FILE_VERSION = 1;
export type ExportFormat = 'png' | 'jpg' | 'webp' | 'svg' | 'pdf';
/** Formats drawn to a canvas. JPG has no transparency, so it gets a white background. */
export type RasterFormat = 'png' | 'jpg' | 'webp';
const RASTER_MIME: Record<RasterFormat, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };

function canvasBlob(canvas: HTMLCanvasElement, type: RasterFormat): Promise<Blob> {
  return new Promise((res, rej) =>
    // A browser that cannot encode the type falls back to PNG: refuse that rather than save PNG bytes under another name.
    canvas.toBlob((bl) => (bl && bl.type === RASTER_MIME[type] ? res(bl) : rej(new Error(bl ? `Este navegador não gera ${type.toUpperCase()}.` : 'Falha ao gerar imagem.'))), RASTER_MIME[type], 0.92),
  );
}

export function serialize(doc: IodDocument): string {
  // Keep only images some paint still uses (undo can orphan them).
  const used = new Set<string>();
  for (const n of Object.values(doc.nodes))
    for (const p of [...n.fills, ...n.styles.flatMap((st) => st.paints)]) if (p.type === 'IMAGE' && p.imageRef) used.add(p.imageRef);
  const images = Object.fromEntries(Object.entries(doc.images).filter(([k]) => used.has(k)));
  return JSON.stringify({ format: 'iod', version: FILE_VERSION, savedAt: new Date().toISOString(), document: { ...doc, images } });
}
export function deserialize(text: string): IodDocument {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('O arquivo não pôde ser lido (JSON inválido).');
  }
  return parseDocument(raw);
}

/** An SVG file, by type or (when the system gives none) by name. */
export const isSvgFile = (f: File) => f.type === 'image/svg+xml' || (!f.type && /\.svg$/i.test(f.name));
/** Files the canvas takes: pictures, videos and SVGs. */
export const isPlaceable = (f: File) => f.type.startsWith('image/') || f.type === 'video/mp4' || f.type === 'video/webm' || isSvgFile(f);

/** Browser fallback: pick a file with an <input type=file>. */
export function pickFileInBrowser(): Promise<{ name: string; content: string } | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.iod,application/json';
    input.onchange = async () => {
      const f = input.files?.[0];
      resolve(f ? { name: f.name, content: await f.text() } : null);
    };
    input.click();
  });
}
export function downloadInBrowser(name: string, blob: Blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function loadImagesUnder(store: DocStore, ids: string[]) {
  const waits: Promise<unknown>[] = [];
  const walk = (id: string) => {
    const n = store.get(id)!;
    for (const f of n.fills) if (f.type === 'IMAGE' && f.imageRef && store.doc.images[f.imageRef]) waits.push(loadImage(f.imageRef, store.doc.images[f.imageRef]));
    n.children.forEach(walk);
  };
  ids.forEach(walk);
  await Promise.all(waits);
}

/** The page a slice is on, when exporting exactly one slice (it exports what lies under it). */
export function sliceExport(store: DocStore, ids: string[]): { page: string; bounds: { x: number; y: number; w: number; h: number } } | null {
  const n = ids.length === 1 ? store.get(ids[0]) : undefined;
  if (n?.type !== 'SLICE') return null;
  let p = store.get(n.parent);
  while (p && p.type !== 'PAGE') p = store.get(p.parent);
  return p ? { page: p.id, bounds: worldBounds(store, n.id) } : null;
}

/** Render nodes (in world space) to an image blob; a single slice renders the page area it covers. */
export async function renderToBlob(store: DocStore, ids: string[], scale: number, type: RasterFormat, pad = 1): Promise<Blob> {
  const slice = sliceExport(store, ids);
  if (slice) {
    const { x, y, w, h } = slice.bounds;
    if (w <= 0 || h <= 0) throw new Error('Nada para exportar.');
    const kids = store.get(slice.page)!.children;
    await loadImagesUnder(store, kids);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext('2d')!;
    if (type === 'jpg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.setTransform(scale, 0, 0, scale, -x * scale, -y * scale);
    drawChildren(ctx, store, kids);
    return canvasBlob(canvas, type);
  }
  const b = visualBounds(store, ids);
  if (!b || b.w <= 0 || b.h <= 0) throw new Error('Nada para exportar.');
  await loadImagesUnder(store, ids);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil((b.w + pad * 2) * scale));
  canvas.height = Math.max(1, Math.ceil((b.h + pad * 2) * scale));
  const ctx = canvas.getContext('2d')!;
  if (type === 'jpg') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  for (const id of ids) {
    const pm = parentMatrix(store, id);
    ctx.setTransform(scale, 0, 0, scale, (pad - b.x) * scale, (pad - b.y) * scale);
    ctx.transform(pm[0], pm[1], pm[2], pm[3], pm[4], pm[5]);
    // A mask exported on its own shows its shape.
    drawNode(ctx, store, id, { asMask: true });
  }
  return canvasBlob(canvas, type);
}

/** Small JPEG of the first page for the home screen (null when it can't be drawn). */
export async function renderThumbnail(store: DocStore, maxW = 400, maxH = 250): Promise<string | null> {
  const root = store.get(store.doc.root)!;
  const page = root.children.map((c) => store.get(c)!).find((n) => n.type === 'PAGE');
  if (!page) return null;
  const ids = page.children.filter((c) => store.get(c)?.visible);
  const canvas = document.createElement('canvas');
  canvas.width = maxW;
  canvas.height = maxH;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = page.fills.find((f) => f.visible && f.type === 'SOLID')?.color ?? '#f2f3f5';
  ctx.fillRect(0, 0, maxW, maxH);
  const b = ids.length ? visualBounds(store, ids) : null;
  if (b && b.w > 0 && b.h > 0) {
    await loadImagesUnder(store, ids);
    const pad = 16;
    const s = Math.min((maxW - pad * 2) / b.w, (maxH - pad * 2) / b.h, 2);
    const ox = (maxW - b.w * s) / 2 - b.x * s,
      oy = (maxH - b.h * s) / 2 - b.y * s;
    ctx.setTransform(s, 0, 0, s, ox, oy);
    drawChildren(ctx, store, ids);
  }
  return canvas.toDataURL('image/jpeg', 0.8);
}
