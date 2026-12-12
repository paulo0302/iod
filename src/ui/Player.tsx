import { onImageLoad, setVideoPlayback } from '../render/images';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Editor } from '../editor/editor';
import { FitMode, HINT_MS, Player, keyName } from '../editor/player';
import { drawPlayer } from '../render/present';
import { Icon } from './icons';

/** Opens a prototype link outside the app (http, https and mail links only). */
function openLink(url: string) {
  if (/^(https?:|mailto:)/i.test(url)) window.open(url, '_blank', 'noopener');
}

/** Full-window presentation of the current page's prototype. */
export function PlayerView({ ed }: { ed: Editor }) {
  const show = ed.presenting!;
  const player = useMemo(() => {
    const p = new Player(ed.store, ed.pageId, show.start);
    p.openUrl = openLink;
    return p;
  }, [ed.store, ed.pageId, show.start]);
  const [, setTick] = useState(0);
  // Videos play while presenting.
  useEffect(() => {
    setVideoPlayback(true);
    return () => setVideoPlayback(false);
  }, []);
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const frame = useRef(0);

  // Draw on demand; keep drawing while something moves.
  const redraw = useRef(() => {});
  redraw.current = () => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const c = canvas.current;
      if (!c) return;
      const now = performance.now();
      const moving = player.tick(now);
      drawPlayer(c.getContext('2d')!, player, now, window.devicePixelRatio || 1);
      if (moving || now - player.hintAt < HINT_MS) redraw.current();
    });
  };

  useEffect(() => {
    const off = player.subscribe(() => {
      setTick((t) => t + 1);
      redraw.current();
    });
    // Edits to the document (or the start screen going away) while presenting.
    // The player runs on a copy, rebuilt from the document with the prototype's state kept.
    const offStore = ed.store.subscribe(() => {
      player.resync();
      if (!player.alive()) ed.stopPresenting();
      else redraw.current();
    });
    // Animated GIFs and playing videos.
    const offImg = onImageLoad(() => redraw.current());
    player.restart();
    if (import.meta.env.DEV) (window as unknown as { iodPlayer: Player }).iodPlayer = player;
    return () => {
      off();
      offStore();
      offImg();
      player.dispose();
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    };
  }, [player, ed]);

  // Canvas size follows the window.
  useEffect(() => {
    const el = wrap.current!;
    const fit = () => {
      const r = el.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const c = canvas.current!;
      c.width = Math.round(r.width * dpr);
      c.height = Math.round(r.height * dpr);
      c.style.width = `${r.width}px`;
      c.style.height = `${r.height}px`;
      player.setView(r.width, r.height);
      redraw.current();
    };
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    fit();
    return () => ro.disconnect();
  }, [player]);

  // Keys belong to the player while it is open (capture: the editor never sees them).
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      e.stopPropagation();
      const k = e.key.toLowerCase();
      const now = performance.now();
      // The prototype's own key interactions come first (Esc always leaves).
      if (k !== 'escape' && !e.repeat && player.key(keyName(e), now)) {
        e.preventDefault();
        redraw.current();
        return;
      }
      if (k === 'escape') {
        e.preventDefault();
        if (document.fullscreenElement) void document.exitFullscreen();
        else if (player.overlays.length) player.back(now);
        else ed.stopPresenting();
      } else if (k === 'r' && !e.ctrlKey && !e.metaKey) player.restart();
      else if (k === 'arrowleft' || k === 'backspace') {
        e.preventDefault();
        player.back(now);
      } else if (k === 'f' && !e.ctrlKey && !e.metaKey) toggleFull();
      else if (k === 'arrowdown' || k === 'arrowup' || k === 'pagedown' || k === 'pageup' || k === ' ') {
        e.preventDefault();
        const step = k === 'pagedown' || k === 'pageup' || k === ' ' ? player.view.h * 0.8 : 60;
        player.wheel(player.view.w / 2, player.view.h / 2, 0, k === 'arrowup' || k === 'pageup' ? -step : step);
      } else if ((e.ctrlKey || e.metaKey) && (k === 'w' || k === 'q')) return;
      else e.preventDefault();
    };
    const stop = (e: Event) => e.stopPropagation();
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', stop, true);
    window.addEventListener('paste', stop, true);
    return () => {
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', stop, true);
      window.removeEventListener('paste', stop, true);
    };
  }, [player, ed]);

  const toggleFull = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void wrap.current?.parentElement?.requestFullscreen().catch(() => {});
  };

  const local = (e: React.PointerEvent | React.WheelEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const flows = ed.flows();
  const flow = flows.find((f) => f.id === show.flow);
  const screen = player.node(player.screen);
  const fits: [FitMode, string][] = [
    ['WIDTH', 'Ajustar à largura'],
    ['FIT', 'Ajustar à janela'],
  ];

  return (
    <div className="player" role="dialog" aria-label="Apresentação do protótipo">
      <div className="player-bar">
        <span className="player-title">
          {flows.length > 1 ? (
            <select aria-label="Fluxo" value={flow?.id ?? ''} onChange={(e) => ed.present(e.target.value)}>
              {!flow && <option value="">Sem fluxo</option>}
              {flows.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          ) : (
            <strong>{flow?.name ?? 'Protótipo'}</strong>
          )}
          <span className="muted">{screen?.name}</span>
          {player.notice && (
            <span className="player-notice" role="status" title={player.notice}>
              {player.notice}
            </span>
          )}
        </span>
        <span className="player-actions">
          <button className="btn ghost" title="Voltar (←)" disabled={!player.history.length && !player.overlays.length} onClick={() => player.back(performance.now())}>
            Voltar
          </button>
          <button className="btn ghost" title="Reiniciar (R)" onClick={() => player.restart()}>
            Reiniciar
          </button>
          <select aria-label="Escala" value={player.fit} onChange={(e) => player.setFit(e.target.value as FitMode)}>
            {fits.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
          <button className="btn ghost" title="Tela cheia (F)" onClick={toggleFull}>
            Tela cheia
          </button>
          <button className="icon-btn" title="Fechar (Esc)" aria-label="Fechar apresentação" onClick={() => ed.stopPresenting()}>
            <Icon.close />
          </button>
        </span>
      </div>
      <div className="player-stage" ref={wrap}>
        <canvas
          ref={canvas}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            const p = local(e);
            player.pointerDown(p.x, p.y, performance.now());
            redraw.current();
          }}
          onPointerUp={(e) => {
            const p = local(e);
            player.pointerUp(p.x, p.y, performance.now());
          }}
          onPointerMove={(e) => {
            const p = local(e);
            player.pointerMove(p.x, p.y, performance.now());
            e.currentTarget.style.cursor = player.reacts(p.x, p.y) ? 'pointer' : 'default';
          }}
          onPointerLeave={(e) => {
            const p = local(e);
            player.pointerMove(p.x, p.y, performance.now());
          }}
          onWheel={(e) => {
            const p = local(e);
            // Shift turns the wheel sideways.
            const [dx, dy] = e.shiftKey && !e.deltaX ? [e.deltaY, 0] : [e.deltaX, e.deltaY];
            player.wheel(p.x, p.y, dx, dy);
          }}
        />
      </div>
    </div>
  );
}
