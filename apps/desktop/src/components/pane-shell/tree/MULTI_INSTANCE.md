# Multi-instance pane tree

`createPaneTreeStore(options)` (`store.ts`) builds one independent pane-tree
instance: its own live layout tree, drag/hover/active-zone state, dismissed/
hidden/collapsed-side/user-placed sets, pane epochs, split-share memory, and
every action that reads or writes them. Two instances never see each other's
state. This exists so more than one interface (Chats today, Workspaces and
future surfaces later) can each own a pane-shell layout without fighting over
one global tree, one global registry area, or one global session-tile set.
`defaultTreeStore` is the pre-existing Chats instance, rebuilt on top of this
factory with its public API (`$layoutTree`, `activateTreePane`, etc.)
preserved exactly, so every existing importer keeps working unchanged.

## `PaneTreeStoreOptions`

| Option | Default | Controls |
|---|---|---|
| `layoutKeys` | the shared `LAYOUT_KEYS` | Storage key namespace (`tree`, `preset`, `dismissed`, `shares`, `sharePartners`, `hiddenTabs`, `placed`, `collapsed`, …) so a second instance's persisted layout never collides with another's. Must be a plain `Record<keyof typeof LAYOUT_KEYS, string>`, not `typeof LAYOUT_KEYS` itself — that type's `as const` literals would force every instance onto the same key strings. |
| `persistence` | the shared `modeLayout` singleton | The mode/shell-scoped persistence backend this instance's atoms read/write through. A non-Chats instance can pass its own `createLayoutPersistence(...)` result for an independent restore/scope lifecycle. |
| `paneArea` | `'panes'` | The `registry` area id this instance's panes register under and adopt from. Since the registry keys entries by area first, pane ids only need to be unique *within* an area — two instances on distinct areas can never collide even on the same id string. A second instance must pass a distinct area (e.g. `'panes:workspace'`) so its contributions, adoption, and keep-alive/offscreen/floating filtering never see, or collide with, the default instance's panes. |
| `paneHandlers` | the shared `pane-handlers.ts` singleton | This instance's own pane closer/opener registry. Pass `createPaneHandlersStore()`. |
| `parkedPanes` | the shared `parked-panes.ts` singleton | This instance's own parked-pane set. Pass `createParkedPanesStore()`. |
| `routeCollapse` | the shared `store-route-collapse.ts` singleton | This instance's own route-collapsed-pane set. Pass `createRouteCollapseStore()`. |
| `viewSplits` | the shared `store-view-splits.ts` singleton | This instance's own view-split weight memory. Pass `createViewSplitsStore()`. |
| `supportsLayoutEdit` | `true` | Whether the shell's layout-edit mode paints edit chrome on this instance. Workspaces sets `false`. |

`isolatedPaneTreeSubStores()` is a convenience that returns fresh
`paneHandlers`/`parkedPanes`/`routeCollapse`/`viewSplits` sub-stores in one
call, for the common case of "I want a fully independent instance, not a
partially-shared one."

## The two worked examples

- **`defaultTreeStore`** (`store.ts`): `createPaneTreeStore()` — every option
  defaulted, so its persisted keys, registry area (`'panes'`), and sub-stores
  are byte-for-byte what Chats has always used. Every existing named export
  (`$layoutTree`, `activateTreePane`, `closeTabPane`, …) is a thin delegate
  onto this instance.
- **`workspacesTreeStore`** (`workspaces-tree-store.ts`): `createPaneTreeStore({
  layoutKeys: WORKSPACES_LAYOUT_KEYS, paneArea: 'panes:workspace', persistence:
  createLayoutPersistence({ mode: 'advanced', shell: 'classic' }, true),
  supportsLayoutEdit: false, ...isolatedPaneTreeSubStores() })` — a fully
  independent instance with its own `hermes.desktop.workspacesLayout.*`
  storage keys. The Workspaces page boots it in
  `app/workspaces/pane-tree.ts` and renders `LayoutTreeRoot store={workspacesTreeStore}`.
  `workspace-chat-tile.tsx` / `workspace-room-tile.tsx` are its pane adapters:
  they open stored sessions as tiles via `openSessionTile(id, ..., 'workspaces')`
  (the M3 refcounted surface mechanism) and mirror `workspace-chat:*` /
  `workspace-room:*` panes into its registry area with
  `paneMirror({ store: workspacesTreeStore, ... })`, reusing `SessionTilePane`
  and `GroupChatWorkspace` rather than re-implementing chat/room rendering.

## Session-tile data vs. pane identity

A stored session's *data* (`SessionTile` record: draft, transcript, queue/reply
keys) is **shared and refcounted** across surfaces, not duplicated —
`openSessionTile(storedSessionId, ..., surface)` / `closeSessionTile(storedSessionId,
surface)` track an `openSurfaces` set on the tile; the record is only actually
evicted when the last surface closes it. This is deliberate: a conversation is
one conversation regardless of which tree it's rendered in. What *is*
independent per surface is the **pane** — each surface gets its own pane id,
mounted/unmounted/positioned independently in its own tree, via `paneMirror`'s
`store`/`prefix` options.

## Adding a third surface

1. Call `createPaneTreeStore({ paneArea: 'panes:yours', layoutKeys: {
   ...distinct keys... }, ...isolatedPaneTreeSubStores() })` and export the
   result as a singleton (see `workspaces-tree-store.ts`).
2. Build an adapter that follows `workspace-chat-tile.tsx`'s shape: a computed
   view filtering `$sessionTiles` to tiles open in your surface, `open`/`close`
   functions calling `openSessionTile`/`closeSessionTile` with your surface
   name, and a `paneMirror({ store: yourTreeStore, prefix: 'your-prefix', ... })`
   call to register panes into your tree's registry area.
3. Don't reimplement chat/session rendering — reuse `SessionTilePane` (or
   whatever the adapter is mirroring) exactly as the Workspaces adapter does.
4. Render `<LayoutTreeRoot store={yourTreeStore} />` (it establishes
   `<PaneTreeProvider store={yourTreeStore}>`, see `store-context.tsx`) or wrap
   with the provider explicitly so the renderer resolves your instance instead
   of the default one. Set `supportsLayoutEdit: false` for surfaces without the
   shell edit tools.

## Known limitations / deliberately out of scope

- **`presets.ts`** and **`stranded-strip-tabs.ts`** are shell-only and read
  `defaultTreeStore`'s flat delegates directly, never `usePaneTree()`. This is
  safe by construction (they can only ever mutate the already-isolated default
  instance) and matches the design brief's allowance for shell-only hooks to
  "run only for the active/default shell tree" rather than being fully
  instance-aware.
- **`store/session-focus.ts`**'s `$focusedTreePaneId`/`$focusedStoredSessionId`
  are still hardwired to `defaultTreeStore`'s `$activeTreeGroup`/`$layoutTree`.
  The Workspaces page tracks its own active tab directly for the sidebar/tab
  selection; a future surface needing cross-surface focus resolution should
  add a surface-aware variant of this module.
- **Shell-wide keyboard actions** (⌘W, ⌘1…⌘9, ⌃Tab) resolve the foreground
  instance via `foreground.ts`: a secondary `LayoutTreeRoot` becomes foreground
  on mount/interaction and restores Chats on unmount. `presets`/`stranded-strip-tabs`
  remain default-only.
- **Workspaces shared-tile parking** is surface-aware: `$parkedTileStoredIds`
  marks a shared session tile unreferenced only when every surface holding it
  reports its pane parked, so parking a Workspaces tab never evicts a transcript
  a visible Chats tab still shows (and vice versa).
- **Naming collision to be aware of:** `components/pane-shell/workspace-scope.ts`
  is a pre-existing, *unrelated* concept — the Bot-Mode-vs-Sessions surface
  switcher inside the single Chats tree. It predates this work and has nothing
  to do with the new multi-instance "Workspaces" surface described here beyond
  sharing the English word. Don't conflate the two when reading the codebase.
