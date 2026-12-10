// PDF export: one page per layer, sized to it (1 px = 1 pt). The desktop
// app prints each layer's SVG to a vector PDF (selectable text, sharp at any
// zoom); the browser build, which cannot, embeds each page as a picture.
import { DocStore } from './doc/store';
import { renderToBlob } from './fileio';
import { renderToSvg } from './render/svg';

/** Largest page side PDF readers accept, in points. */
const MAX_SIDE = 14400;
/** Resolution of pages drawn as pictures (browser), as a multiple of 1 pt. */
const RASTER_SCALE = 2;

const sizeOf = (svg: string): { w: number; h: number } => {
  const m = /<svg[^>]*\swidth="([\d.]+)"[^>]*\sheight="([\d.]+)"/.exec(svg);
  return { w: m ? +m[1] : 1, h: m ? +m[2] : 1 };
};

/** Each layer as one page of a single PDF, in the order given. */
export async function renderToPdf(store: DocStore, ids: string[]): Promise<Blob> {
  if (!ids.length) throw new Error('Nada para exportar.');
  if (window.iod?.renderPdf) {
    const pages = [];
    for (const [i, id] of ids.entries()) {
      const svg = await renderToSvg(store, [id], `p${i}_`);
      const s = sizeOf(svg);
      pages.push({ svg, w: Math.min(MAX_SIDE, s.w), h: Math.min(MAX_SIDE, s.h) });
    }
    const data = await window.iod.renderPdf({ pages });
    return new Blob([data], { type: 'application/pdf' });
  }
  const pages: RasterPage[] = [];
  for (const id of ids) {
    const blob = await renderToBlob(store, [id], RASTER_SCALE, 'jpg', 0);
    const bmp = await createImageBitmap(blob);
    pages.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), pxW: bmp.width, pxH: bmp.height, w: Math.min(MAX_SIDE, bmp.width / RASTER_SCALE), h: Math.min(MAX_SIDE, bmp.height / RASTER_SCALE) });
    bmp.close();
  }
  return rasterPdf(pages);
}

interface RasterPage {
  jpeg: Uint8Array;
  pxW: number;
  pxH: number;
  /** Page size in points. */
  w: number;
  h: number;
}

/** A minimal PDF whose pages each show one JPEG filling the page. */
export function rasterPdf(pages: RasterPage[]): Blob {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let size = 0;
  const push = (b: Uint8Array | string) => {
    const u = typeof b === 'string' ? enc.encode(b) : b;
    parts.push(u);
    size += u.length;
  };
  const f = (v: number) => +v.toFixed(3);
  // Objects: 1 catalog, 2 pages, then per page: page, content, image.
  const obj = (n: number, body: () => void) => {
    offsets[n] = size;
    push(`${n} 0 obj\n`);
    body();
    push('\nendobj\n');
  };
  push('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  const kids = pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
  obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => push(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`));
  pages.forEach((p, i) => {
    const page = 3 + i * 3,
      content = page + 1,
      image = page + 2;
    obj(page, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(p.w)} ${f(p.h)}] /Resources << /XObject << /Im0 ${image} 0 R >> >> /Contents ${content} 0 R >>`));
    const ops = `q ${f(p.w)} 0 0 ${f(p.h)} 0 0 cm /Im0 Do Q`;
    obj(content, () => push(`<< /Length ${ops.length} >>\nstream\n${ops}\nendstream`));
    obj(image, () => {
      push(`<< /Type /XObject /Subtype /Image /Width ${p.pxW} /Height ${p.pxH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`);
      push(p.jpeg);
      push('\nendstream');
    });
  });
  const count = 3 + pages.length * 3;
  const xref = size;
  push(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let n = 1; n < count; n++) push(`${String(offsets[n]).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts as BlobPart[], { type: 'application/pdf' });
}
