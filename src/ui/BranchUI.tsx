import { useEffect, useState } from 'react';
import { Review, branchOf, branchesOf, createBranch, mergeIntoMain, review, updateFromMain } from '../branches';
import { Change } from '../editor/branch';
import { RecentFile, workspace } from '../workspace';
import { useSession, useShell } from './hooks';
import { Icon } from './icons';
import { fullTime } from './time';

const KIND: Record<Change['kind'], { label: string; cls: string }> = {
  added: { label: 'Novo', cls: 'new' },
  changed: { label: 'Alterado', cls: 'changed' },
  removed: { label: 'Removido', cls: 'removed' },
};


/** Changes grouped by page. */
function ChangeList({ list, file }: { list: Change[]; file: string[] }) {
  if (!list.length && !file.length) return <p className="muted">Nenhuma alteração.</p>;
  const pages = [...new Set(list.map((c) => c.pageName))];
  return (
    <div className="branch-changes">
      {file.length > 0 && (
        <ul className="lib-changes">
          {file.map((f) => (
            <li key={f}>
              <span className="lib-badge changed">Alterado</span>
              <span className="lib-change-name">{f}</span>
              <span className="muted">Arquivo</span>
            </li>
          ))}
        </ul>
      )}
      {pages.map((p) => (
        <div key={p}>
          <h4 className="branch-page">{p}</h4>
          <ul className="lib-changes">
            {list
              .filter((c) => c.pageName === p)
              .map((c) => (
                <li key={c.id}>
                  <span className={`lib-badge ${KIND[c.kind].cls}`}>{KIND[c.kind].label}</span>
                  <span className="lib-change-name">{c.name}</span>
                  <span className="muted">{c.type}</span>
                </li>
              ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** A branch: what it changed, what its main file changed, conflicts, merge and update. */
function BranchReview({ say, onClose }: { say: (m: string) => void; onClose: () => void }) {
  const session = useSession()!;
  const shell = useShell()!;
  const ref = branchOf(session)!;
  const [r, setR] = useState<Review | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [keep, setKeep] = useState<Record<string, 'branch' | 'main'>>({});
  const load = () => {
    setError('');
    review(workspace, shell, session)
      .then(setR)
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [session]);
  const side = (id: string) => keep[id] ?? 'branch';
  const act = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await fn();
      say(done);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const ours = r ? r.ours.layers.length + r.ours.file.length : 0;
  const theirs = r ? r.theirs.layers.length + r.theirs.file.length : 0;
  return (
    <>
      <p className="lib-lead">
        Branch <strong>{ref.name}</strong> de <strong>{r?.mainName ?? ref.mainName}</strong>, criado em {fullTime(ref.at)}.
      </p>
      {error && <p className="lib-msg error">{error}</p>}
      {!r && !error && <p className="muted">Comparando com o arquivo principal…</p>}
      {r && (
        <>
          <section className="lib-section">
            <h3>Alterações neste branch {ours > 0 && <span className="muted">· {ours}</span>}</h3>
            <ChangeList list={r.ours.layers} file={r.ours.file} />
          </section>
          {theirs > 0 && (
            <section className="lib-section">
              <h3>
                Alterações no principal desde o branch <span className="muted">· {theirs}</span>
              </h3>
              <ChangeList list={r.theirs.layers} file={r.theirs.file} />
            </section>
          )}
          {r.conflicts.length > 0 && (
            <section className="lib-section">
              <h3>Conflitos {<span className="muted">· {r.conflicts.length}</span>}</h3>
              <p className="muted">Os dois arquivos mudaram estas camadas. Escolha qual versão fica.</p>
              <ul className="branch-conflicts">
                {r.conflicts.map((c) => (
                  <li key={c.id}>
                    <span className="lib-change-name">
                      {c.label}
                      {c.page && <span className="muted"> · {c.page}</span>}
                    </span>
                    <div className="seg" role="radiogroup" aria-label={`Versão de ${c.label}`}>
                      {(['branch', 'main'] as const).map((s) => (
                        <button key={s} role="radio" aria-checked={side(c.id) === s} className={side(c.id) === s ? 'on' : ''} onClick={() => setKeep({ ...keep, [c.id]: s })}>
                          {s === 'branch' ? 'Branch' : 'Principal'}
                        </button>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <div className="lib-actions">
            {theirs > 0 && (
              <button className="btn" disabled={busy} onClick={() => void act(() => updateFromMain(workspace, session, r, side), `Branch atualizado com ${r.mainName}. Ctrl+Z desfaz.`)}>
                Atualizar com o principal
              </button>
            )}
            <button
              className="btn primary"
              disabled={busy || !ours}
              title={ours ? undefined : 'Nada para mesclar: o branch não tem alterações.'}
              onClick={() => void act(() => mergeIntoMain(workspace, shell, session, r, side), `Mesclado em ${r.mainName}. Ctrl+Z, lá, desfaz.`)}
            >
              Mesclar no principal
            </button>
          </div>
          <p className="muted small">
            Mesclar abre o principal com as alterações aplicadas (um passo de desfazer). {theirs > 0 && 'As alterações do principal também passam para este branch.'}
          </p>
        </>
      )}
      <div className="lib-actions">
        <button className="btn" onClick={() => void shell.open(ref.main, true).then((s) => !s && setError(`O arquivo principal “${ref.mainName}” não foi encontrado.`))}>
          Abrir o arquivo principal
        </button>
      </div>
    </>
  );
}

/** A main file: its branches, and making a new one. */
function MainBranches({ say, onClose }: { say: (m: string) => void; onClose: () => void }) {
  const session = useSession()!;
  const shell = useShell()!;
  const [list, setList] = useState<RecentFile[] | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    branchesOf(shell, session.key)
      .then(setList)
      .catch(() => setList([]));
  }, [shell, session.key]);
  const create = async () => {
    const n = name.trim();
    if (!n) return setError('Dê um nome ao branch.');
    setBusy(true);
    try {
      await createBranch(workspace, shell, session, n);
      say(`Branch “${n}” criado. Edite à vontade; o arquivo principal não muda até você mesclar.`);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <p className="lib-lead">Um branch é uma cópia deste arquivo para explorar mudanças. Depois, revise e mescle o que quiser de volta.</p>
      {error && <p className="lib-msg error">{error}</p>}
      <form
        className="branch-new"
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <input aria-label="Nome do branch" placeholder="Nome do branch (ex.: Novo cabeçalho)" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.stopPropagation()} maxLength={200} autoFocus />
        <button className="btn primary" disabled={busy}>
          Criar branch
        </button>
      </form>
      <section className="lib-section">
        <h3>Branches deste arquivo {list && list.length > 0 && <span className="muted">· {list.length}</span>}</h3>
        {!list ? (
          <p className="muted">Carregando…</p>
        ) : !list.length ? (
          <p className="muted">Nenhum branch ainda.</p>
        ) : (
          <ul className="branch-list">
            {list.map((b) => (
              <li key={b.key}>
                <Icon.branch />
                <span className="lib-change-name">{b.name.replace(`${session.file.name} / `, '')}</span>
                <span className="muted">{fullTime(b.updatedAt)}</span>
                <button className="btn" onClick={() => void shell.open(b.key, true).then(onClose)}>
                  Abrir
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <p className="muted small">Para apagar um branch, feche-o e remova-o na tela de início.</p>
    </>
  );
}

export function BranchDialog({ say, onClose }: { say: (m: string) => void; onClose: () => void }) {
  const session = useSession()!;
  const isBranch = !!branchOf(session);
  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="modal lib-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Branches"
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') onClose();
        }}
      >
        <div className="plugin-head">
          <h2>{isBranch ? 'Revisar e mesclar' : 'Branches'}</h2>
          <button className="icon-btn" aria-label="Fechar" title="Fechar (Esc)" onClick={onClose}>
            <Icon.close />
          </button>
        </div>
        <div className="lib-scroll">{isBranch ? <BranchReview say={say} onClose={onClose} /> : <MainBranches say={say} onClose={onClose} />}</div>
      </div>
    </div>
  );
}
