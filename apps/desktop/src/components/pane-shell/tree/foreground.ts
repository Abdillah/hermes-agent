/**
 * The pane-tree instance shell-wide keyboard/global actions target (⌘W, ⌘1…⌘9, ⌃Tab). Chats'
 * `defaultTreeStore` is the foreground until a secondary surface mounts or receives interaction;
 * its root layout restores the default on unmount.
 */
import { atom } from 'nanostores'

import { defaultTreeStore, type PaneTreeStore } from './store'

export const $foregroundPaneTree = atom<PaneTreeStore>(defaultTreeStore)

/** Read the current foreground instance at event time. */
export const foregroundPaneTree = (): PaneTreeStore => $foregroundPaneTree.get()

/** Switch shell-wide pane actions to `tree` (idempotent). */
export function setForegroundPaneTree(tree: PaneTreeStore): void {
  if ($foregroundPaneTree.get() !== tree) {
    $foregroundPaneTree.set(tree)
  }
}
