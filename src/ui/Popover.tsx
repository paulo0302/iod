import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Icon } from './icons';

/**
 * A floating panel to the left of the element that opened it (the
 * properties panel). Closes on Esc or a click outside it; clicks on the
 * canvas keep it open so on-canvas handles can be dragged.
 */
export function Popover(props: { anchor: HTMLElement; title: ReactNode; onClose: () => void; children: ReactNode; width?: number }) {
  const { anchor, onClose, width = 248 } = props;
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: 0, top: 0 });

  useLayoutEffect(() => {
    const place = () => {
      const a = anchor.getBoundingClientRect();
      const h = ref.current?.offsetHeight ?? 300;
      const panel = anchor.closest('aside')?.getBoundingClientRect();
      const left = Math.max(8, (panel?.left ?? a.left) - width - 8);
      const top = Math.max(8, Math.min(a.top - 8, window.innerHeight - h - 8));
      setPos({ left, top });
    };
    place();
    const ro = new ResizeObserver(place);
    if (ref.current) ro.observe(ref.current);
    window.addEventListener('resize', place);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', place);
    };
  }, [anchor, width]);

  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target as HTMLElement;
      if (ref.current?.contains(t) || anchor.contains(t) || t.tagName === 'CANVAS' || t.closest('.popover')) return;
      onClose();
    };
    // Esc closes the popover first, wherever the focus is (not the selection).
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      e.preventDefault();
      onClose();
    };
    window.addEventListener('pointerdown', down);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('pointerdown', down);
      window.removeEventListener('keydown', key, true);
    };
  }, [anchor, onClose]);

  return (
    <div
      ref={ref}
      className="popover"
      role="dialog"
      aria-label={typeof props.title === 'string' ? props.title : undefined}
      style={{ left: pos.left, top: pos.top, width }}
      onKeyDown={(e) => {
        // Keys typed here never reach the canvas shortcuts.
        e.stopPropagation();
      }}
    >
      <header className="popover-head">
        <span>{props.title}</span>
        <button className="icon-btn" aria-label="Fechar" onClick={onClose}>
          <Icon.close />
        </button>
      </header>
      {props.children}
    </div>
  );
}
