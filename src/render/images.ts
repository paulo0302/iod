// Decoded images (and animated GIFs and videos) shared by the canvas, exports and the
// properties panel, plus their rotated and adjusted versions.
import { FILTER_KEYS, ImageFilters, hasFilters, isVideoUrl } from '../doc/types';

/** Something drawable with its size. */
export interface Picture {
  src: CanvasImageSource;
  w: number;
  h: number;
  /** Changes when the picture shows another frame (GIF, video). */
  frame: number;
  /** An animated GIF or a video. */
  moving: boolean;
}

type Anim = { frames: HTMLCanvasElement[]; times: number[]; total: number };
interface Entry {
  url: string;
  img: HTMLImageElement | null;
  video: HTMLVideoElement | null;
  anim: Anim | null;
  ready: Promise<Picture>;
  lastSeen: number;
}

const cache = new Map<string, Entry>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((f) => f());

/** Called whenever a picture becomes drawable (or an animation moves on). */
export function onImageLoad(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

const MAX_FRAMES = 400;
const MAX_FRAME_PIXELS = 4096 * 4096;

/** Decode every frame of an animated GIF (when the browser can). */
async function decodeAnim(url: string): Promise<Anim | null> {
  const Dec = (window as unknown as { ImageDecoder?: new (o: { data: ArrayBuffer; type: string }) => ImageDecoderLike }).ImageDecoder;
  if (!Dec) return null;
  const data = await (await fetch(url)).arrayBuffer();
  const dec = new Dec({ data, type: 'image/gif' });
  try {
    await dec.tracks.ready;
    const count = Math.min(MAX_FRAMES, dec.tracks.selectedTrack?.frameCount ?? 1);
    if (count < 2) return null;
    const frames: HTMLCanvasElement[] = [];
    const times: number[] = [];
    let total = 0;
    for (let i = 0; i < count; i++) {
      const { image } = await dec.decode({ frameIndex: i });
      const w = image.displayWidth,
        h = image.displayHeight;
      if (w * h > MAX_FRAME_PIXELS) {
        image.close();
        return null;
      }
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      c.getContext('2d')!.drawImage(image as unknown as CanvasImageSource, 0, 0);
      // Like browsers, frames of 10 ms or less show for 100 ms.
      const raw = (image.duration ?? 100000) / 1000;
      total += raw <= 10 ? 100 : raw;
      times.push(total);
      frames.push(c);
      image.close();
    }
    return { frames, times, total };
  } finally {
    dec.close();
  }
}
interface ImageDecoderLike {
  tracks: { ready: Promise<void>; selectedTrack: { frameCount: number } | null };
  decode(o: { frameIndex: number }): Promise<{ image: { displayWidth: number; displayHeight: number; duration: number | null; close(): void } }>;
  close(): void;
}

function entry(ref: string, url: string): Entry {
  let e = cache.get(ref);
  if (e && e.url === url) return e;
  const made: Entry = { url, img: null, video: null, anim: null, ready: null!, lastSeen: 0 };
  if (isVideoUrl(url)) {
    const v = document.createElement('video');
    v.muted = true;
    v.loop = true;
    v.playsInline = true;
    v.preload = 'auto';
    made.video = v;
    made.ready = new Promise<Picture>((res, rej) => {
      v.onloadeddata = () => {
        res(pictureOf(made)!);
        notify();
      };
      v.onerror = () => rej(new Error('Vídeo inválido.'));
    });
    v.src = url;
  } else {
    const img = new Image();
    made.img = img;
    made.ready = new Promise<Picture>((res, rej) => {
      img.onload = () => {
        res(pictureOf(made)!);
        notify();
        if (url.startsWith('data:image/gif')) {
          decodeAnim(url)
            .then((a) => {
              if (a) {
                made.anim = a;
                notify();
              }
            })
            .catch(() => {
              // Shown still (first frame).
            });
        }
      };
      img.onerror = () => rej(new Error('Imagem inválida.'));
    });
    img.src = url;
  }
  cache.set(ref, made);
  return made;
}

let started = 0;
function pictureOf(e: Entry): Picture | null {
  if (e.video) {
    const v = e.video;
    if (v.readyState < 2 || !v.videoWidth) return null;
    return { src: v, w: v.videoWidth, h: v.videoHeight, frame: Math.floor(v.currentTime * 30), moving: true };
  }
  if (e.anim) {
    const a = e.anim;
    const t = (performance.now() - started) % a.total;
    const i = Math.max(0, a.times.findIndex((x) => t < x));
    return { src: a.frames[i], w: a.frames[i].width, h: a.frames[i].height, frame: i, moving: true };
  }
  const img = e.img!;
  return img.complete && img.naturalWidth ? { src: img, w: img.naturalWidth, h: img.naturalHeight, frame: 0, moving: false } : null;
}

// ---- Animation clock: redraw while moving pictures are on screen ----------
let ticking = 0;
let videosPlay = false;
function tick() {
  const now = performance.now();
  let moving = false;
  for (const e of cache.values()) {
    if (now - e.lastSeen > 1000) {
      if (e.video && !e.video.paused) e.video.pause();
      continue;
    }
    if (e.anim) moving = true;
    if (e.video) {
      if (videosPlay && e.video.paused) void e.video.play().catch(() => undefined);
      if (!videosPlay && !e.video.paused) e.video.pause();
      if (videosPlay) moving = true;
    }
  }
  if (moving) notify();
  ticking = moving ? window.setTimeout(tick, 40) : 0;
}
function seen(e: Entry) {
  e.lastSeen = performance.now();
  if (!started) started = e.lastSeen;
  if (!ticking && (e.anim || (e.video && videosPlay))) ticking = window.setTimeout(tick, 40);
}

/** Videos play while a prototype is presented; on the canvas they show their first frame. */
export function setVideoPlayback(on: boolean) {
  videosPlay = on;
  for (const e of cache.values())
    if (e.video) {
      if (!on) {
        e.video.pause();
        e.video.currentTime = 0;
      }
    }
  if (on && !ticking) ticking = window.setTimeout(tick, 40);
}

/** The picture now (current frame) if it is decoded; starts decoding otherwise. */
export function imageNow(ref: string, url: string | undefined): Picture | null {
  if (!url) return null;
  const e = entry(ref, url);
  seen(e);
  return pictureOf(e);
}

export const loadImage = (ref: string, url: string) => entry(ref, url).ready;

// ---- Rotated and adjusted versions ------------------------------------------
const MAX_PROCESS = 4096;
const processed = new Map<string, HTMLCanvasElement>();
const MAX_PROCESSED = 48;

/** The picture turned by quarter turns and with its adjustments applied (cached). */
export function adjusted(ref: string, pic: Picture, rotation: number, filters: ImageFilters | undefined): Picture {
  const rot = (((Math.round(rotation / 90) * 90) % 360) + 360) % 360;
  const fx = hasFilters(filters) ? filters : undefined;
  if (!rot && !fx) return pic;
  // Videos change every frame: only their rotation is applied (adjustments would be too slow).
  const key = `${ref}|${pic.frame}|${rot}|${fx ? FILTER_KEYS.map((k) => fx[k].toFixed(3)).join(',') : ''}`;
  let c = processed.get(key);
  if (!c || pic.src instanceof HTMLVideoElement) {
    const k = Math.min(1, MAX_PROCESS / Math.max(pic.w, pic.h));
    const sw = Math.max(1, Math.round(pic.w * k)),
      sh = Math.max(1, Math.round(pic.h * k));
    const turned = rot === 90 || rot === 270;
    c = document.createElement('canvas');
    c.width = turned ? sh : sw;
    c.height = turned ? sw : sh;
    const ctx = c.getContext('2d', { willReadFrequently: !!fx })!;
    ctx.translate(c.width / 2, c.height / 2);
    ctx.rotate((rot * Math.PI) / 180);
    ctx.drawImage(pic.src, -sw / 2, -sh / 2, sw, sh);
    if (fx && !(pic.src instanceof HTMLVideoElement)) applyFilters(ctx, c.width, c.height, fx);
    if (!(pic.src instanceof HTMLVideoElement)) {
      if (processed.size >= MAX_PROCESSED) processed.delete(processed.keys().next().value!);
      processed.set(key, c);
    }
  }
  return { src: c, w: c.width, h: c.height, frame: pic.frame, moving: pic.moving };
}

/** Exposure, contrast, saturation, temperature, tint, highlights and shadows, per pixel. */
export function applyFilters(ctx: CanvasRenderingContext2D, w: number, h: number, f: ImageFilters) {
  const data = ctx.getImageData(0, 0, w, h);
  const d = data.data;
  const exp = Math.pow(2, f.exposure * 1.5);
  const con = 1 + f.contrast;
  const sat = 1 + f.saturation;
  const tr = 1 + f.temperature * 0.2,
    tb = 1 - f.temperature * 0.2,
    tg = 1 - f.tint * 0.15;
  for (let i = 0; i < d.length; i += 4) {
    let r = d[i] / 255,
      g = d[i + 1] / 255,
      b = d[i + 2] / 255;
    r *= exp;
    g *= exp;
    b *= exp;
    // Shadows lift or deepen the dark tones, highlights the light ones.
    const l0 = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const lc = Math.min(1, Math.max(0, l0));
    const tone = f.shadows * 0.35 * (1 - lc) * (1 - lc) + f.highlights * 0.35 * lc * lc;
    r += tone;
    g += tone;
    b += tone;
    r = (r - 0.5) * con + 0.5;
    g = (g - 0.5) * con + 0.5;
    b = (b - 0.5) * con + 0.5;
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    r = l + (r - l) * sat;
    g = l + (g - l) * sat;
    b = l + (b - l) * sat;
    r *= tr;
    b *= tb;
    g *= tg;
    d[i] = Math.max(0, Math.min(255, r * 255));
    d[i + 1] = Math.max(0, Math.min(255, g * 255));
    d[i + 2] = Math.max(0, Math.min(255, b * 255));
  }
  ctx.putImageData(data, 0, 0);
}

// ---- Files --------------------------------------------------------------------
export const MAX_VIDEO_BYTES = 100 * 1024 * 1024;

/** Read an image or video file as a data: URL plus a content hash used as its key. */
export async function readImageFile(file: Blob): Promise<{ ref: string; url: string; width: number; height: number }> {
  const video = /^video\/(mp4|webm)$/.test(file.type);
  if (!video && !/^image\/(png|jpeg|gif|webp)$/.test(file.type)) throw new Error('Formato não suportado (use PNG, JPG, GIF, WebP, MP4 ou WebM).');
  if (video && file.size > MAX_VIDEO_BYTES) throw new Error('O vídeo passa de 100 MB.');
  const bytes = await file.arrayBuffer();
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const ref = [...hash.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
  const url = await new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result as string);
    r.onerror = () => rej(new Error('Não foi possível ler o arquivo.'));
    r.readAsDataURL(file);
  });
  const pic = await loadImage(ref, url);
  return { ref, url, width: pic.w, height: pic.h };
}

/** A still frame of a picture as a PNG data: URL (for SVG export of videos and adjusted images). */
export function pictureDataUrl(pic: Picture): string {
  if (pic.src instanceof HTMLImageElement && !pic.moving) return pic.src.src;
  const c = document.createElement('canvas');
  c.width = pic.w;
  c.height = pic.h;
  c.getContext('2d')!.drawImage(pic.src, 0, 0, pic.w, pic.h);
  return c.toDataURL('image/png');
}
