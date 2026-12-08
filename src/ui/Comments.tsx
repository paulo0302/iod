import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Pt } from '../doc/geom';
import { CommentMessage, CommentThread, MAX_COMMENT } from '../doc/types';
import { Editor, cleanAuthor } from '../editor/editor';
import { TextField } from './ComponentPanel';
import { Section } from './fields';
import { useEditor } from './hooks';
import { Icon } from './icons';
import { fullTime, relativeTime } from './time';

// ---- Who is writing -----------------------------------------------------
const AUTHOR_KEY = 'iod.author';

let authorName: string | null = null;
const authorListeners = new Set<() => void>();
const readAuthor = () => {
  if (authorName == null) {
    try {
      authorName = localStorage.getItem(AUTHOR_KEY) || 'Você';
    } catch {
      authorName = 'Você';
    }
  }
  return authorName;
};
function setAuthor(v: string) {
  authorName = cleanAuthor(v);
  try {
    localStorage.setItem(AUTHOR_KEY, authorName);
  } catch {
    // Storage unavailable: the name lasts for this session only.
  }
  authorListeners.forEach((f) => f());
}
const subscribeAuthor = (f: () => void) => {
  authorListeners.add(f);
  return () => void authorListeners.delete(f);
};

/** The name put on new comments, kept on this computer. */
export function useAuthor(): [string, (v: string) => void] {
  return [useSyncExternalStore(subscribeAuthor, readAuthor), setAuthor];
}

const PALETTE = ['#14b8a6', '#3b82f6', '#8b5cf6', '#ec4899', '#f97316', '#eab308', '#22c55e', '#06b6d4'];
/** A steady color per author name. */
function authorColor(name: string) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) | 0;
  return PALETTE[Math.abs(h) % PALETTE.length];
}
const initial = (name: string) => [...name.trim()][0]?.toUpperCase() ?? '?';

function Avatar({ name, size = 20 }: { name: string; size?: number }) {
  return (
    <span className="cm-avatar" style={{ background: authorColor(name), width: size, height: size, fontSize: size * 0.5 }} aria-hidden="true">
      {initial(name)}
    </span>
  );
}

// ---- Composer -----------------------------------------------------------
/** A text box that posts on Enter (Shift+Enter for a new line). */
function Composer({ placeholder, initialText = '', submitLabel, onSubmit, onCancel, autoFocus }: { placeholder: string; initialText?: string; submitLabel: string; onSubmit: (text: string) => void; onCancel?: () => void; autoFocus?: boolean }) {
  const [text, setText] = useState(initialText);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (autoFocus) ref.current?.focus();
  }, [autoFocus]);
  // Grows with its text up to a limit.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    // scrollHeight leaves out the borders.
    const full = el.scrollHeight + el.offsetHeight - el.clientHeight;
    el.style.height = `${Math.min(160, full)}px`;
    el.style.overflowY = full > 160 ? 'auto' : 'hidden';
  }, [text]);
  const send = () => {
    if (!text.trim()) return;
    onSubmit(text);
    setText('');
  };
  return (
    <div className="cm-composer">
      <textarea
        ref={ref}
        rows={1}
        value={text}
        maxLength={MAX_COMMENT}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            send();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            onCancel?.();
          }
        }}
      />
      <button className="cm-send" title={submitLabel} aria-label={submitLabel} disabled={!text.trim()} onClick={send}>
        <Icon.send />
      </button>
    </div>
  );
}

// ---- Thread -------------------------------------------------------------
function Message({ ed, t, m, first }: { ed: Editor; t: CommentThread; m: CommentMessage; first: boolean }) {
  const [editing, setEditing] = useState(false);
  return (
    <div className="cm-msg">
      <div className="cm-msg-head">
        <Avatar name={m.author} />
        <strong>{m.author}</strong>
        <span className="muted" title={fullTime(m.at)}>
          {relativeTime(m.at)}
          {m.edited ? ' · editado' : ''}
        </span>
        <span className="cm-msg-tools">
          <button className="icon-btn" title="Editar" aria-label="Editar comentário" onClick={() => setEditing(true)}>
            <Icon.pen />
          </button>
          <button className="icon-btn" title={first ? 'Excluir a conversa' : 'Excluir'} aria-label={first ? 'Excluir a conversa' : 'Excluir comentário'} onClick={() => ed.deleteMessage(t.id, m.id)}>
            <Icon.trash />
          </button>
        </span>
      </div>
      {editing ? (
        <Composer
          autoFocus
          placeholder="Editar comentário"
          initialText={m.text}
          submitLabel="Salvar"
          onSubmit={(v) => {
            ed.editMessage(t.id, m.id, v);
            setEditing(false);
          }}
          onCancel={() => setEditing(false)}
        />
      ) : (
        <p className="cm-text">{m.text}</p>
      )}
    </div>
  );
}

/** The open thread, beside its pin. */
function ThreadCard({ ed, t, at, author }: { ed: Editor; t: CommentThread; at: Pt; author: string }) {
  const list = useRef<HTMLDivElement>(null);
  const count = t.messages.length;
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [count]);
  return (
    <div className="cm-card" style={place(ed, at)} role="dialog" aria-label="Conversa" onPointerDown={(e) => e.stopPropagation()}>
      <div className="cm-card-head">
        <strong>Comentário</strong>
        <button
          className={'icon-btn' + (t.resolved ? ' on' : '')}
          title={t.resolved ? 'Reabrir' : 'Marcar como resolvido'}
          aria-label={t.resolved ? 'Reabrir' : 'Marcar como resolvido'}
          aria-pressed={t.resolved}
          onClick={() => ed.resolveThread(t.id, !t.resolved)}
        >
          <Icon.check />
        </button>
        <button className="icon-btn" title="Fechar (Esc)" aria-label="Fechar conversa" onClick={() => ed.openComment(null)}>
          <Icon.close />
        </button>
      </div>
      <div className="cm-msgs" ref={list}>
        {t.messages.map((m, i) => (
          <Message key={m.id} ed={ed} t={t} m={m} first={i === 0} />
        ))}
      </div>
      <Composer key={t.id} autoFocus placeholder="Responder" submitLabel="Responder" onSubmit={(v) => ed.reply(t.id, v, author)} onCancel={() => ed.openComment(null)} />
    </div>
  );
}

/** Card position: to the right of the pin, kept inside the canvas. */
function place(ed: Editor, at: Pt): React.CSSProperties {
  const W = 300;
  const left = at.x + 40 + W > ed.viewport.w ? Math.max(8, at.x - W - 12) : at.x + 40;
  const top = Math.max(8, Math.min(at.y - 32, ed.viewport.h - 260));
  return { left, top, width: W };
}

// ---- Pins on the canvas -------------------------------------------------
function Pin({ ed, t, open }: { ed: Editor; t: CommentThread; open: boolean }) {
  const [drag, setDrag] = useState<Pt | null>(null);
  const start = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const p = drag ?? ed.toScreen(ed.commentPos(t));
  const first = t.messages[0];
  const stage = (e: React.PointerEvent) => {
    const r = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  return (
    <button
      className={'cm-pin' + (open ? ' open' : '') + (t.resolved ? ' resolved' : '')}
      style={{ left: p.x, top: p.y - 30, background: t.resolved ? undefined : authorColor(first.author) }}
      title={`${first.author}: ${first.text.slice(0, 80)}`}
      aria-label={`Comentário de ${first.author}${t.resolved ? ' (resolvido)' : ''}`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { x: e.clientX, y: e.clientY, moved: false };
      }}
      onPointerMove={(e) => {
        const s = start.current;
        if (!s) return;
        if (!s.moved && Math.hypot(e.clientX - s.x, e.clientY - s.y) < 4) return;
        s.moved = true;
        setDrag(stage(e));
      }}
      onPointerUp={(e) => {
        const s = start.current;
        start.current = null;
        if (s?.moved) {
          const q = stage(e);
          setDrag(null);
          ed.moveThread(t.id, ed.toWorld(q.x, q.y));
        } else ed.openComment(open ? null : t.id);
      }}
      onPointerCancel={() => {
        start.current = null;
        setDrag(null);
      }}
    >
      {t.resolved ? <Icon.check /> : initial(first.author)}
      {t.messages.length > 1 && <span className="cm-count">{t.messages.length}</span>}
    </button>
  );
}

/** Comment pins, the open thread and the new-comment box, over the canvas. */
export function CommentLayer() {
  const ed = useEditor();
  const [author] = useAuthor();
  if (ed.readOnly) return null;
  const on = ed.tool === 'COMMENT' || ed.showComments;
  const threads = ed.comments().filter((t) => ed.showResolved || !t.resolved || t.id === ed.openThread);
  const open = on ? threads.find((t) => t.id === ed.openThread) : undefined;
  const draft = ed.draftComment;
  return (
    <div className="cm-layer">
      {on && threads.map((t) => <Pin key={t.id} ed={ed} t={t} open={t.id === ed.openThread} />)}
      {open && <ThreadCard key={open.id} ed={ed} t={open} at={ed.toScreen(ed.commentPos(open))} author={author} />}
      {draft && (
        <>
          <span className="cm-pin draft" style={{ left: ed.toScreen(draft).x, top: ed.toScreen(draft).y - 30 }} aria-hidden="true">
            <Avatar name={author} size={22} />
          </span>
          <div className="cm-card" style={place(ed, ed.toScreen(draft))} role="dialog" aria-label="Novo comentário" onPointerDown={(e) => e.stopPropagation()}>
            <Composer autoFocus placeholder="Adicionar um comentário" submitLabel="Publicar" onSubmit={(v) => ed.addComment(v, author)} onCancel={() => ed.cancelDraftComment()} />
          </div>
        </>
      )}
    </div>
  );
}

// ---- Right panel --------------------------------------------------------
/** The comment tool's panel: every thread on the page. */
export function CommentsPanel() {
  const ed = useEditor();
  const [author, setAuthor] = useAuthor();
  const all = ed.comments();
  const list = all.filter((t) => ed.showResolved || !t.resolved).slice().reverse();
  const resolved = all.filter((t) => t.resolved).length;
  return (
    <>
      <Section title="Comentários">
        <div className="prop-row">
          <span className="muted">Seu nome</span>
          <TextField value={author} label="Seu nome nos comentários" onCommit={setAuthor} />
        </div>
        <label className="check">
          <input type="checkbox" checked={ed.showResolved} onChange={(e) => ed.setShowResolved(e.target.checked)} />
          Mostrar resolvidos{resolved ? ` (${resolved})` : ''}
        </label>
        <label className="check">
          <input type="checkbox" checked={ed.showComments} onChange={() => ed.toggleComments()} />
          Mostrar no canvas fora desta ferramenta (Shift+C)
        </label>
      </Section>
      <div className="cm-list" role="list">
        {!list.length && <span className="muted cm-empty">{all.length ? 'Nenhum comentário aberto.' : 'Clique em qualquer lugar do canvas para comentar.'}</span>}
        {list.map((t) => {
          const first = t.messages[0];
          const last = t.messages[t.messages.length - 1];
          const replies = t.messages.length - 1;
          return (
            <button key={t.id} role="listitem" className={'cm-item' + (t.id === ed.openThread ? ' on' : '') + (t.resolved ? ' resolved' : '')} onClick={() => ed.openComment(t.id, true)}>
              <span className="cm-msg-head">
                <Avatar name={first.author} />
                <strong>{first.author}</strong>
                <span className="muted" title={fullTime(last.at)}>
                  {relativeTime(last.at)}
                </span>
                {t.resolved && (
                  <span className="cm-done" title="Resolvido">
                    <Icon.check />
                  </span>
                )}
              </span>
              <span className="cm-excerpt">{first.text}</span>
              {replies > 0 && <span className="muted">{replies === 1 ? '1 resposta' : `${replies} respostas`}</span>}
            </button>
          );
        })}
      </div>
    </>
  );
}
