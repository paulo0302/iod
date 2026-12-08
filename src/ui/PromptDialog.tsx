import { useState } from 'react';

/** Small modal asking for one line of text (Electron has no window.prompt). */
export function PromptDialog(props: { title: string; label: string; placeholder?: string; confirm: string; onDone: (value: string | null) => void }) {
  const [value, setValue] = useState('');
  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && props.onDone(null)}>
      <form
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={props.title}
        onSubmit={(e) => {
          e.preventDefault();
          props.onDone(value.trim());
        }}
      >
        <h2>{props.title}</h2>
        <label>
          <span>{props.label}</span>
          <input
            autoFocus
            value={value}
            placeholder={props.placeholder}
            maxLength={120}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Escape') props.onDone(null);
            }}
          />
        </label>
        <div className="modal-actions">
          <button type="button" className="btn" onClick={() => props.onDone(null)}>
            Cancelar
          </button>
          <button type="submit" className="btn primary">
            {props.confirm}
          </button>
        </div>
      </form>
    </div>
  );
}
