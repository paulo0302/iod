// What keeps a document consistent after every transaction: styles, component
// instances, bound variables, boolean shapes and auto layout. The editor's
// document and the player's working copy both use it.
import { DocStore } from '../doc/store';
import { updateBooleans } from '../render/boolean';
import { syncComponents } from './components';
import { relayout } from './layout';
import { syncStyles } from './styles';
import { syncVariables } from './variables';

/** Run the syncs at the end of each of the store's transactions; `hold` lists layers auto layout must not move. */
export function installNormalize(store: DocStore, hold: Set<string> = new Set()) {
  store.normalize = (touched) => {
    syncStyles(store, touched);
    syncComponents(store, store.touchedIds());
    syncVariables(store, store.touchedIds());
    // The syncs may have changed instances and bound layers too.
    const all = store.touchedIds();
    updateBooleans(store, all);
    relayout(store, all, hold);
  };
}
