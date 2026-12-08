// Decoded image cache shared by the canvas, exports and the properties panel.
const cache = new Map<string, { img: HTMLImageElement; ready: Promise<HTMLImageElement> }>();
const listeners = new Set<() => void>();

/** Called whenever a newly decoded image becomes drawable. */
export function onImageLoad(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

function entry(ref: string, url: string) {
  let e = cache.get(ref);
  if (!e) {
    const img = new Image();
    const ready = new Promise<HTMLImageElement>((res, rej) => {
      img.onload = () => {
        res(img);
        listeners.forEach((f) => f());
      };
      img.onerror = () => rej(new Error('Imagem inválida.'));
    });
    img.src = url;
    e = { img, ready };
    cache.set(ref, e);
  }
  return e;
}

/** The decoded image if it is ready now; starts decoding otherwise. */
export function imageNow(ref: string, url: string | undefined): HTMLImageElement | null {
  if (!url) return null;
  const { img } = entry(ref, url);
  return img.complete && img.naturalWidth ? img : null;
}

export const loadImage = (ref: string, url: string) => entry(ref, url).ready;

/** Read a file as a data: URL plus a content hash used as its key. */
export async function readImageFile(file: Blob): Promise<{ ref: string; url: string; width: number; height: number }> {
  if (!/^image\/(png|jpeg|gif|webp)$/.test(file.type)) throw new Error('Formato de imagem não suportado (use PNG, JPG, GIF ou WebP).');
  const bytes = await file.arrayBuffer();
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const ref = [...hash.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
  const url = await new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result as string);
    r.onerror = () => rej(new Error('Não foi possível ler a imagem.'));
    r.readAsDataURL(file);
  });
  const img = await loadImage(ref, url);
  return { ref, url, width: img.naturalWidth, height: img.naturalHeight };
}
