import { atom } from 'nanostores'

/**
 * INSTANTIABLE (design/multi-instance-panetree.md M2): `createPaneHandlersStore()` builds one
 * independent closer/opener registry. `defaultPaneHandlersStore` is the one Chats has always used;
 * every name below it is a thin delegate, so every existing importer keeps working unchanged. A
 * second pane-tree instance passes its OWN `createPaneHandlersStore()` result as
 * `PaneTreeStoreOptions.paneHandlers` to keep its closers/openers independent of Chats'.
 */
export function createPaneHandlersStore() {
  // Pane visibility owners register their Close and Open handlers here for the tree store to invoke.
  const paneClosers: Record<string, () => void> = {}
  const paneOpeners: Record<string, () => void> = {}

  /** Pane ids whose Close an app store owns. True for the main workspace, whose
   *  pane can't leave the tree but whose TAB can still be emptied — the close
   *  GESTURE (⌘-click / middle-click) keys off this rather than `uncloseable`.
   *  An atom, not a lookup: a closer registered by a wiring EFFECT lands after
   *  the strip's first paint, and a plain read would leave that tab gestureless
   *  until something else happened to re-render it. */
  const $panesWithCloser = atom<ReadonlySet<string>>(new Set())

  /** Route a pane's Close through the app store that owns its visibility.
   *  Passing no closer unregisters (a wiring effect's cleanup). */
  function registerPaneCloser(paneId: string, close?: () => void) {
    if (close) {
      paneClosers[paneId] = close
    } else {
      delete paneClosers[paneId]
    }

    $panesWithCloser.set(new Set(Object.keys(paneClosers)))
  }

  /**
   * Route a pane's "show it" intent through the app store that owns its
   * visibility — the mirror of `registerPaneCloser`, so a preset can reveal a
   * toggle-gated pane (e.g. the terminal, whose visibility ⌃`/`$terminalTakeover`
   * owns) while the toggle stays truthful. Applying a preset opens every pane it
   * places, except the ones it places resting.
   */
  function registerPaneOpener(paneId: string, open: () => void) {
    paneOpeners[paneId] = open
  }

  const paneCloser = (paneId: string): (() => void) | undefined => paneClosers[paneId]

  const paneOpener = (paneId: string): (() => void) | undefined => paneOpeners[paneId]

  return { $panesWithCloser, registerPaneCloser, registerPaneOpener, paneCloser, paneOpener }
}

export type PaneHandlersStore = ReturnType<typeof createPaneHandlersStore>

export const defaultPaneHandlersStore = createPaneHandlersStore()

export const $panesWithCloser = defaultPaneHandlersStore.$panesWithCloser
export const registerPaneCloser = defaultPaneHandlersStore.registerPaneCloser
export const registerPaneOpener = defaultPaneHandlersStore.registerPaneOpener
export const paneCloser = defaultPaneHandlersStore.paneCloser
export const paneOpener = defaultPaneHandlersStore.paneOpener

type TabCloseHook = (paneId: string, close: () => void) => void

let tabCloseHook: TabCloseHook | undefined

/** ⌘⇧T's history (`store/closed-tabs.ts`) wraps every tab Close: it reads the
 *  pane BEFORE the close (a closer may unregister it, losing what it was) and
 *  records it AFTER, only if the close really took the pane off screen. */
export function onTabPaneClose(hook: TabCloseHook) {
  tabCloseHook = hook
}

export const runTabPaneClose = (paneId: string, close: () => void): void =>
  tabCloseHook ? tabCloseHook(paneId, close) : close()
