/**
 * React face of the instantiable pane-tree store (design/multi-instance-panetree.md M1).
 *
 * `usePaneTree()` resolves to `defaultTreeStore` (the Chats instance) when no
 * `PaneTreeProvider` is mounted above it, so every existing renderer component
 * that imports the module-level delegate exports from `./store` directly keeps
 * working unchanged. `LayoutTreeRoot store={…}` establishes this provider for
 * a secondary instance (the Workspaces page passes `workspacesTreeStore`), and
 * the renderer tree (`TreeGroup`, `TreeSplit`, `KeepAlivePanes`, …) resolves
 * state/actions from the in-scope instance rather than module globals.
 */

import { createContext, type ReactNode, useContext } from 'react'

import { defaultTreeStore, type PaneTreeStore } from './store'

const PaneTreeStoreContext = createContext<PaneTreeStore>(defaultTreeStore)

export function PaneTreeProvider({ children, store }: { children: ReactNode; store: PaneTreeStore }) {
  return <PaneTreeStoreContext.Provider value={store}>{children}</PaneTreeStoreContext.Provider>
}

/** The pane-tree instance in scope: the nearest `PaneTreeProvider`'s, or `defaultTreeStore`
 *  (the Chats instance) when none is mounted. */
export const usePaneTree = (): PaneTreeStore => useContext(PaneTreeStoreContext)
