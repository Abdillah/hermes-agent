/**
 * The Workspaces surface's own pane-tree instance (design/multi-instance-panetree.md M4): fully
 * isolated from `defaultTreeStore` -- its own tree/drag/hover state, its own closer/opener/
 * parked-pane/route-collapse/view-split sub-stores (`isolatedPaneTreeSubStores`), its own registry
 * area (`'panes:workspace'`, never `'panes'`), and its own persisted storage keys. A pane
 * contributed to one instance can never be adopted into the other (M2), and a stored session
 * opened as a tile in one surface shares its underlying data with the other but gets an
 * independent pane (M3).
 *
 * The Workspaces page boots this instance via `app/workspaces/pane-tree.ts` and renders it with
 * `LayoutTreeRoot store={workspacesTreeStore}`; `workspace-chat-tile.tsx` and
 * `workspace-room-tile.tsx` register its member tabs, and `workspaces-tree-store.test.ts` proves
 * the isolation from Chats.
 */
import { createLayoutPersistence } from '@/lib/layout-persistence'
import type { LAYOUT_KEYS } from '@/lib/layout-persistence'

import { createPaneTreeStore, isolatedPaneTreeSubStores, type PaneTreeStore } from './store'

/** Distinct storage keys so Workspaces' persisted layout never collides with (or is overwritten
 *  by) Chats'. A plain `Record`, not `typeof LAYOUT_KEYS`, for the same reason `store.ts` documents
 *  on `PaneTreeStoreOptions.layoutKeys`. */
const WORKSPACES_LAYOUT_KEYS: Record<keyof typeof LAYOUT_KEYS, string> = {
  floating: 'hermes.desktop.workspacesLayout.floatingPanes.v1',
  tree: 'hermes.desktop.workspacesLayout.tree.v2',
  preset: 'hermes.desktop.workspacesLayout.preset.active',
  panes: 'hermes.desktop.workspacesLayout.paneStates.v1',
  dismissed: 'hermes.desktop.workspacesLayout.dismissedPanes.v1',
  shares: 'hermes.desktop.workspacesLayout.paneShare.v1',
  sharePartners: 'hermes.desktop.workspacesLayout.paneSharePartners.v1',
  hiddenTabs: 'hermes.desktop.workspacesLayout.hiddenStripTabs.v1',
  placed: 'hermes.desktop.workspacesLayout.userPlacedPanes.v1',
  flipped: 'hermes.desktop.workspacesLayout.panesFlipped',
  collapsed: 'hermes.desktop.workspacesLayout.collapsedTreeSides.v1'
}

/** Workspaces is one surface with one arrangement -- it does not follow Chats' Simple/Advanced x
 *  classic/portal scoping, so this scope is fixed rather than read from `modeLayout`. */
const workspacesPersistence = createLayoutPersistence({ mode: 'advanced', shell: 'classic' }, true)

export const workspacesTreeStore: PaneTreeStore = createPaneTreeStore({
  layoutKeys: WORKSPACES_LAYOUT_KEYS,
  paneArea: 'panes:workspace',
  persistence: workspacesPersistence,
  supportsLayoutEdit: false,
  ...isolatedPaneTreeSubStores()
})
