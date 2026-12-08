// Controls of an image paint: how it fits, crop, turn, tile size, replace and adjustments.
import { FILTER_KEYS, ImageFilters, ImageScaleMode, Paint, hasFilters, isVideoUrl, noFilters } from '../doc/types';
import { readImageFile } from '../render/images';
import { Num } from './fields';
import { useEditor } from './hooks';

const FILTER_LABEL: Record<keyof ImageFilters, string> = {
  exposure: 'Exposição',
  contrast: 'Contraste',
  saturation: 'Saturação',
  temperature: 'Temperatura',
  tint: 'Matiz',
  highlights: 'Realces',
  shadows: 'Sombras',
};
const MODES: [ImageScaleMode, string][] = [
  ['FILL', 'Preencher'],
  ['FIT', 'Ajustar'],
  ['CROP', 'Recortar'],
  ['TILE', 'Repetir'],
];

function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.click();
  });
}

export function ImagePaintControls({ paint, index, onChange }: { paint: Paint; index: number; onChange: (p: Paint, key?: string) => void }) {
  const ed = useEditor();
  const url = paint.imageRef ? ed.store.doc.images[paint.imageRef] : undefined;
  const video = isVideoUrl(url);
  const filters = paint.filters ?? noFilters();
  const setFilter = (k: keyof ImageFilters, v: number, live?: boolean) => {
    const next = { ...filters, [k]: Math.max(-1, Math.min(1, v)) };
    onChange({ ...paint, filters: hasFilters(next) ? next : undefined }, live ? `filter-${k}` : undefined);
  };
  const cropping = ed.cropEdit?.index === index && ed.selection.includes(ed.cropEdit.id);
  return (
    <div className="img-ctl">
      <div className="pp-image">
        {video ? <video className="pp-image-thumb" src={url} muted /> : <img className="pp-image-thumb" src={url} alt="" />}
        <div className="img-btns">
          <select
            aria-label="Ajuste da imagem"
            value={paint.scaleMode ?? 'FILL'}
            onChange={(e) => {
              const mode = e.target.value as ImageScaleMode;
              if (mode === 'CROP' && ed.selection.length === 1) return ed.startCrop(ed.selection[0], index);
              onChange({ ...paint, scaleMode: mode });
            }}
          >
            {MODES.map(([m, l]) => (
              <option key={m} value={m}>
                {l}
              </option>
            ))}
          </select>
          <div className="img-row">
            <button className="btn" title="Girar 90°" onClick={() => ed.rotateImage(index)}>
              ↻ 90°
            </button>
            {ed.selection.length === 1 && (
              <button className={'btn' + (cropping ? ' on' : '')} aria-pressed={cropping} title="Arraste a imagem e os cantos no canvas (Enter termina)" onClick={() => (cropping ? ed.endCrop() : ed.startCrop(ed.selection[0], index))}>
                {cropping ? 'Concluir' : 'Recortar'}
              </button>
            )}
          </div>
          <button
            className="btn"
            onClick={async () => {
              const f = await pickFile('image/png,image/jpeg,image/gif,image/webp,video/mp4,video/webm');
              if (!f) return;
              try {
                ed.replaceImage(index, await readImageFile(f));
              } catch (err) {
                ed.say(err instanceof Error ? err.message : String(err));
              }
            }}
          >
            Trocar {video ? 'vídeo' : 'imagem'}…
          </button>
        </div>
      </div>
      {paint.scaleMode === 'TILE' && (
        <Num label="▦" title="Tamanho do bloco repetido" value={paint.tileScale ?? 1} scale={100} suffix="%" min={0.01} max={100} onCommit={(v, live) => onChange({ ...paint, tileScale: v }, live ? 'tile' : undefined)} />
      )}
      {video && <p className="muted small">O vídeo toca durante a apresentação do protótipo. No canvas aparece o primeiro quadro.</p>}
      {!video && (
        <div className="img-filters">
          {FILTER_KEYS.map((k) => (
            <label key={k}>
              <span>{FILTER_LABEL[k]}</span>
              <input
                type="range"
                min={-100}
                max={100}
                value={Math.round(filters[k] * 100)}
                aria-label={FILTER_LABEL[k]}
                onChange={(e) => setFilter(k, +e.target.value / 100, true)}
                onDoubleClick={() => setFilter(k, 0)}
              />
              <output>{Math.round(filters[k] * 100)}</output>
            </label>
          ))}
          {hasFilters(paint.filters) && (
            <button className="link-btn" onClick={() => onChange({ ...paint, filters: undefined })}>
              Redefinir ajustes
            </button>
          )}
        </div>
      )}
    </div>
  );
}
