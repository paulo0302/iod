import { useEffect, useState } from 'react';
import { IodNode } from '../doc/types';
import {
  AssetChange,
  LibraryPayload,
  acceptUpdate,
  changesSince,
  disableLibrary,
  enableLibrary,
  hasUpdate,
  isPrivate,
  pendingUpdates,
  publishableComponents,
  swapLibrary,
  usageOf,
  usedLibraries,
} from '../editor/library';
import { stylesOf } from '../editor/styles';
import { collectionsOf } from '../editor/variables';
import { LibraryMeta } from '../workspace';
import { useEditor, useLibraries, useSession } from './hooks';
import { Icon } from './icons';
import { fullTime } from './time';

const KIND: Record<AssetChange['kind'], string> = { component: 'Componente', style: 'Estilo', variables: 'Coleção de variáveis' };
const CHANGE: Record<AssetChange['change'], string> = { new: 'Novo', changed: 'Alterado', removed: 'Removido' };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const counts = (m: { components: number; styles: number; variables: number }) =>
  [plural(m.components, 'componente', 'componentes'), plural(m.styles, 'estilo', 'estilos'), plural(m.variables, 'variável', 'variáveis')].join(' · ');

function Changes({ list }: { list: AssetChange[] }) {
  if (!list.length) return null;
  return (
    <ul className="lib-changes">
      {list.map((c) => (
        <li key={c.id}>
          <span className={`lib-badge ${c.change}`}>{CHANGE[c.change]}</span>
          <span className="lib-change-name">{c.name}</span>
          <span className="muted">{KIND[c.kind]}</span>
        </li>
      ))}
    </ul>
  );
}

/** Publishing this file's components, styles and variables. */
function ThisFile({ say }: { say: (m: string) => void }) {
  const ed = useEditor();
  const session = useSession()!;
  const hub = useLibraries();
  const meta = hub.meta(session.key);
  const [published, setPublished] = useState<LibraryPayload | null | undefined>(meta ? undefined : null);
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!meta) return setPublished(null);
    let live = true;
    hub
      .load(session.key)
      .then((l) => live && setPublished(l?.payload ?? null))
      .catch(() => live && setPublished(null));
    return () => {
      live = false;
    };
  }, [hub, session.key, meta?.version]);
  const comps = publishableComponents(ed.store).length;
  const styles = stylesOf(ed.store).filter((s) => !s.lib && !isPrivate(s.name)).length;
  const vars = collectionsOf(ed.store)
    .filter((c) => !c.lib && !isPrivate(c.name))
    .reduce((k, c) => k + c.variables.length, 0);
  const changes = published === undefined ? [] : changesSince(ed.store, published);
  const empty = !comps && !styles && !vars;
  const publish = async () => {
    setBusy(true);
    try {
      await hub.publish(ed.store, session.key, session.file.name, description.trim());
      setDescription('');
      say(meta ? 'Mudanças publicadas.' : 'Biblioteca publicada. Outros arquivos já podem usá-la.');
    } catch (e) {
      say(`Não foi possível publicar: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(false);
    }
  };
  if (ed.store.get(session.key)?.branch)
    return (
      <section className="lib-section">
        <h3>Este arquivo</h3>
        <p className="muted">Branches não publicam bibliotecas. Mescle este branch no arquivo principal e publique de lá.</p>
      </section>
    );
  return (
    <section className="lib-section">
      <h3>Este arquivo</h3>
      {meta ? (
        <p className="muted">
          Publicado como <strong>{meta.name}</strong> em {fullTime(meta.at)}. {counts(meta)}.
        </p>
      ) : (
        <p className="muted">Publique os componentes, estilos e variáveis deste arquivo para usá-los em outros arquivos. Nomes que começam com . ou _ ficam só neste arquivo.</p>
      )}
      {!meta && !empty && <p>{counts({ components: comps, styles, variables: vars })} serão publicados.</p>}
      {meta && published !== undefined && (changes.length ? <p>{plural(changes.length, 'mudança não publicada', 'mudanças não publicadas')}:</p> : <p className="muted">Nada mudou desde a última publicação.</p>)}
      <Changes list={meta ? changes : []} />
      {(!meta || changes.length > 0) && !empty && (
        <label className="lib-desc">
          <span>Descrição {meta ? 'das mudanças' : ''} (opcional)</span>
          <textarea rows={2} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
        </label>
      )}
      {empty && !meta && <p className="muted">Crie componentes, estilos ou variáveis para ter o que publicar.</p>}
      <div className="lib-actions">
        {meta && (
          <button
            className="btn"
            disabled={busy}
            onClick={() => {
              if (!window.confirm(`Despublicar "${meta.name}"? Arquivos que já usam a biblioteca mantêm suas cópias, mas não recebem mais atualizações.`)) return;
              setBusy(true);
              hub
                .unpublish(session.key)
                .then(() => say('Biblioteca despublicada.'))
                .catch((e) => say(String(e)))
                .finally(() => setBusy(false));
            }}
          >
            Despublicar
          </button>
        )}
        <button className="btn primary" disabled={busy || (empty && !meta) || (!!meta && (published === undefined || !changes.length))} onClick={() => void publish()}>
          {busy ? 'Publicando…' : meta ? 'Publicar mudanças' : 'Publicar'}
        </button>
      </div>
    </section>
  );
}

/** A library this file uses: its status, updates, swapping and removal. */
function UsedLibrary({ node, others, say }: { node: IodNode; others: LibraryMeta[]; say: (m: string) => void }) {
  const ed = useEditor();
  const hub = useLibraries();
  const key = node.library!.key;
  const meta = hub.meta(key);
  const update = hasUpdate(node, meta?.version);
  const [review, setReview] = useState<AssetChange[] | null>(null);
  const [swapTo, setSwapTo] = useState('');
  const u = usageOf(ed.store, key);
  const use = [plural(u.instances, 'instância', 'instâncias'), plural(u.styles, 'camada com estilo', 'camadas com estilos'), plural(u.variables, 'uso de variável', 'usos de variáveis')].join(' · ');
  const load = async () => {
    const l = await hub.load(key);
    if (!l) throw new Error('A biblioteca não pôde ser lida.');
    return l.payload;
  };
  return (
    <li className="lib-item">
      <div className="lib-row">
        <span className="lib-name">
          <Icon.library /> {node.name}
        </span>
        {!meta ? <span className="lib-badge removed">Não publicada</span> : update ? <span className="lib-badge new">Atualização</span> : <span className="muted">Atualizada</span>}
      </div>
      <span className="muted">
        {node.library!.at ? `Versão de ${fullTime(node.library!.at)}` : ''} · {use}
      </span>
      {update && meta && (
        <>
          {meta.description && <span className="lib-note">“{meta.description}”</span>}
          {review ? (
            <>
              {review.length ? <Changes list={review} /> : <span className="muted">Nenhuma cópia deste arquivo muda; a versão será registrada.</span>}
              <div className="lib-actions">
                <button className="btn" onClick={() => setReview(null)}>
                  Agora não
                </button>
                <button
                  className="btn primary"
                  onClick={() =>
                    void load()
                      .then((p) => {
                        acceptUpdate(ed.store, p);
                        setReview(null);
                        say(`${node.name} atualizada.`);
                      })
                      .catch((e) => say(String(e instanceof Error ? e.message : e)))
                  }
                >
                  Atualizar
                </button>
              </div>
            </>
          ) : (
            <div className="lib-actions">
              <button
                className="btn primary"
                onClick={() =>
                  void load()
                    .then((p) => setReview(pendingUpdates(ed.store, p)))
                    .catch((e) => say(String(e instanceof Error ? e.message : e)))
                }
              >
                Revisar atualização
              </button>
            </div>
          )}
        </>
      )}
      <div className="lib-actions">
        {others.length > 0 && (
          <>
            <select aria-label={`Trocar ${node.name} por`} value={swapTo} onChange={(e) => setSwapTo(e.target.value)}>
              <option value="">Trocar por outra biblioteca…</option>
              {others.map((m) => (
                <option key={m.key} value={m.key}>
                  {m.name}
                </option>
              ))}
            </select>
            <button
              className="btn"
              disabled={!swapTo}
              onClick={() =>
                void hub
                  .load(swapTo)
                  .then((l) => {
                    if (!l) throw new Error('A biblioteca não pôde ser lida.');
                    const r = swapLibrary(ed.store, key, l.payload);
                    setSwapTo('');
                    say(
                      `Trocado por ${l.payload.info.name}: ${plural(r.components, 'instância', 'instâncias')}, ${plural(r.styles, 'estilo', 'estilos')}, ${plural(r.variables, 'variável', 'variáveis')}.` +
                        (r.missing ? ` ${plural(r.missing, 'uso continua', 'usos continuam')} em ${node.name}: não há nada com o mesmo nome na nova biblioteca.` : ''),
                    );
                  })
                  .catch((e) => say(String(e instanceof Error ? e.message : e)))
              }
            >
              Trocar
            </button>
          </>
        )}
        <button
          className="btn"
          onClick={() => {
            if (disableLibrary(ed.store, key)) say(`${node.name} removida deste arquivo.`);
            else say(`${node.name} ainda está em uso (${use}). Desvincule as instâncias e estilos, ou troque por outra biblioteca, antes de remover.`);
          }}
        >
          Remover
        </button>
      </div>
    </li>
  );
}

/** Libraries: publish this file, and use, update, swap or remove the workspace's libraries. */
export function LibrariesDialog({ onClose }: { onClose: () => void }) {
  const ed = useEditor();
  const session = useSession()!;
  const hub = useLibraries();
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState('');
  useEffect(() => void hub.refresh(), [hub]);
  const used = usedLibraries(ed.store);
  const usedKeys = new Set(used.map((n) => n.library!.key));
  const available = hub.list.filter((m) => m.key !== session.key && !usedKeys.has(m.key));
  const enable = async (m: LibraryMeta) => {
    setBusy(m.key);
    try {
      const l = await hub.load(m.key);
      if (!l) throw new Error('A biblioteca não pôde ser lida.');
      enableLibrary(ed.store, l.payload);
      setMsg(`${m.name} adicionada. Os componentes dela estão em Ativos; os estilos e variáveis, nos seletores.`);
    } catch (e) {
      setMsg(String(e instanceof Error ? e.message : e));
    } finally {
      setBusy('');
    }
  };
  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="modal lib-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Bibliotecas"
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') onClose();
        }}
      >
        <div className="plugin-head">
          <h2>Bibliotecas</h2>
          <button className="icon-btn" aria-label="Fechar" title="Fechar (Esc)" onClick={onClose}>
            <Icon.close />
          </button>
        </div>
        {msg && (
          <p className="lib-msg" role="status">
            {msg}
          </p>
        )}
        {hub.error && <p className="lib-msg error">Não foi possível ler as bibliotecas: {hub.error}</p>}
        <div className="lib-scroll">
          <ThisFile say={setMsg} />
          {used.length > 0 && (
            <section className="lib-section">
              <h3>Usadas neste arquivo</h3>
              <ul className="lib-list">
                {used.map((n) => (
                  <UsedLibrary key={n.id} node={n} others={hub.list.filter((m) => m.key !== session.key && m.key !== n.library!.key)} say={setMsg} />
                ))}
              </ul>
            </section>
          )}
          <section className="lib-section">
            <h3>Disponíveis</h3>
            {!available.length && (
              <p className="muted">
                {hub.list.some((m) => m.key !== session.key) ? 'Você já usa todas as bibliotecas publicadas.' : 'Nenhuma outra biblioteca publicada ainda. Publique um arquivo para usá-lo como biblioteca em outros arquivos.'}
              </p>
            )}
            <ul className="lib-list">
              {available.map((m) => (
                <li className="lib-item" key={m.key}>
                  <div className="lib-row">
                    <span className="lib-name">
                      <Icon.library /> {m.name}
                    </span>
                    <button className="btn primary" disabled={!!busy} onClick={() => void enable(m)}>
                      {busy === m.key ? 'Adicionando…' : 'Usar'}
                    </button>
                  </div>
                  <span className="muted">
                    {counts(m)} · {fullTime(m.at)}
                  </span>
                  {m.description && <span className="lib-note">“{m.description}”</span>}
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}

