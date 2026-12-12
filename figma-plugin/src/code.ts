// Plugin entry: shows the panel and runs the export it asks for.
import { Scope, exportToIod } from './convert';

figma.showUI(__html__, { width: 320, height: 540, themeColors: true });

const sendSelection = () => figma.ui.postMessage({ type: 'selection', count: figma.currentPage.selection.length, page: figma.currentPage.name });
figma.on('selectionchange', sendSelection);
figma.on('currentpagechange', sendSelection);
sendSelection();

figma.ui.onmessage = async (msg: { type: string; scope?: Scope }) => {
  if (msg.type === 'close') return figma.closePlugin();
  if (msg.type !== 'export') return;
  try {
    const result = await exportToIod(msg.scope ?? 'file', (text) => figma.ui.postMessage({ type: 'progress', text }));
    figma.ui.postMessage({ type: 'done', ...result });
  } catch (err) {
    figma.ui.postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
