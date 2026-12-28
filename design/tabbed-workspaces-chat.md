# tabbed-workspaces-chat

- **Date:** 2026-12-28
- **Status:** abandoned for now — risk investigation found blocking pane-registry, keep-alive,
  and session-ownership coupling. Revisit only after the prerequisites in §8 are designed.
- **Area:** Workspaces center pane / pane-shell layout tree
- **Scope:** Portal-shell Workspaces overlay. Chats' existing tab behavior must stay unchanged.

## 1. Goal

Let the Workspaces center pane host multiple tabs — workspace chats and rooms — using the same
pane-shell tab machinery Chats uses:

- multiple open chats and rooms
- per-tab session state (transcript, streaming, composer, draft)
- keep-alive hidden tabs
- tab switching, closing, reordering
- eventually split panes and drag-to-dock if needed

The critical constraint: **Workspaces tab state must be isolated from Chats' layout and
persistence.** A split, close, reorder, or tab switch inside Workspaces must not change Chats'
`$layoutTree`, active group, hidden panes, drag state, or saved layout.

## 2. Current state

### Chats tabs

Chats tabs are not a standalone component; they are the window's global pane-shell tree:

- `components/pane-shell/tree/store.ts` owns `$layoutTree`, active/hover groups, hidden/dismissed
  panes, dragging, drag hints, pane epochs, collapsed sides, pane handlers, layout persistence,
  and actions.
- `components/pane-shell/tree/model.ts` owns pure tree operations (split/group/move/normalize).
- `components/pane-shell/tree/renderer/**` renders groups as tabs and splits as resizable zones.
- `$sessionTiles` (`store/session-states.ts`) mounts each chat tab as a `SessionTilePane` with its
  own `SessionViewProvider`, composer scope, and keep-alive state.
- `LayoutTreeRoot` already accepts a `view` atom (`$workspaceLayoutView`), but that is a read-only
  alternate view for the phone terminal dock; renderer interactions still call global actions.

### Workspaces center

`WorkspacesView` is a separate route overlay rendered beside the shell tree. Its center currently
mounts one surface:

- chat → `PrimaryChatSurface` (`ChatView`)
- room → `GroupChatWorkspace`

There is no Workspaces tab strip. The current overlay does not participate in `$layoutTree`.

### Why a second `<LayoutTreeRoot>` does not work today

The tree is a singleton with module-level state and direct action imports. Rendering a second root
with another `view` atom only changes what is drawn; clicking a tab or dragging a split still calls
global actions that mutate the Chats tree.

## 3. Decision

Use the real pane-shell tree in Workspaces through an **instantiable tree store + React context**.
Keep the existing Chats tree as the default singleton so callers outside the tree do not change.

**Outcome (2026-12-28): abandoned for now.** The risk investigation in §8 found blocking coupling
in the global pane registry/adoption, keep-alive hosts, and singleton session-tile ownership.
The migration plan below is retained for future reference, not approved for implementation.

Rejected alternatives:

- **Share the global tree:** simplest to mount, but Workspaces tab changes alter Chats immediately
  and persist into Chats' layout.
- **Duplicate tree files for Workspaces:** avoids cross-state bugs initially but creates two
  diverging renderers/stores and maintenance drift.
- **Local tab strip only:** low-risk and useful as a fallback, but does not provide the real
  pane-shell semantics (splits, drag-to-dock, shared tab behavior, keep-alive hosts).

## 4. Architecture

### 4.1 Instantiable tree store

Extract the state and actions in `tree/store.ts` into a factory:

```ts
createPaneTreeStore({
  defaultTree,
  persistence: { key, codec },
  shellFeatures: { editMode, presets, routeCollapse }
})
```

Each instance owns:

- tree atom + active/hover group
- drag/hover/drop state
- hidden/dismissed/strip-tab sets
- pane epochs and parked/offscreen panes
- pane closer/opener maps and `$panesWithCloser`
- split weights/view state and persistence
- actions: activate, close, move, reorder, split weights, minimize, tab strip, etc.

The existing module exports stay as delegates to the default shell instance:

```ts
export const defaultTreeStore = createPaneTreeStore(shellOptions)
export const $layoutTree = defaultTreeStore.$tree
export const activateTreePane = defaultTreeStore.activatePane
```

This keeps existing callers (keybinds, sidebar, session actions, preview, route overlays, etc.)
on Chats' tree without imports changing.

### 4.2 Context-aware renderer

Add:

```tsx
PaneTreeProvider
usePaneTree()
```

Default context value is `defaultTreeStore`. Tree renderer/helper files resolve state and actions
through the context instead of importing module globals directly:

- `renderer/index.tsx`
- `renderer/tree-group.tsx`
- `renderer/tree-split.tsx`
- `renderer/keep-alive-panes.tsx`
- `renderer/narrow-overlays.tsx`
- `renderer/floating-panes.tsx`
- `renderer/edit-bar.tsx`
- `renderer/layout-picker.tsx`
- `renderer/drag-session.ts`
- `tree/zone-editor.tsx`, `tree/tab-key-hints.tsx`, tab-selection helpers
- `tree/close-focused-tab.ts`

Existing Chats rendering keeps the default provider (no behavior change). A second provider wraps
the Workspaces tree.

### 4.3 Handle risk #2: direct global actions

This is the primary prerequisite. Today `renderer/tree-group.tsx` alone imports ~30 symbols from
`../store`, and `tree-split.tsx` imports several more. If Workspaces reused them directly:

- activating a Workspaces tab would mutate the Chats tree (or fail to find the group)
- closing a Workspaces tab could close/hide a Chats pane or trigger a Chats closer
- a Workspaces split drag would write weights/persist the Chats tree
- global `$treeDragging` / `$dropHint` would light both trees at once
- global `$treePaneEpochs` / hidden sets would collide by pane ID
- global keyboard `⌘W` / tab cycling would target the wrong tree
- mounting a second root would register duplicate global edit-mode / geometry listeners

Handling:

1. All tree renderer actions and reactive state come from the instance context.
2. `pane-handlers`, parked/offscreen state, epochs, hidden/dismissed sets, drag/drop, and persistence
   move into the factory instance.
3. The default singleton keeps the existing export names for external callers.
4. Shell-only root hooks (`useLayoutEditHotkey`, `trackActiveTreeGroup`,
   `publishWorkspaceGeometry`, layout presets, route-collapse) are disabled/neutralized for the
   Workspaces instance.
5. Keep-alive hosts and pane contributions are filtered to panes belonging to that tree instance.

### 4.4 Workspaces instance and panes

Workspaces creates its own tree store with an isolated persistence key, e.g.

```ts
hermes.desktop.workspacesLayout.v2
```

One open question to resolve during implementation: whether that tree is **per workspace entry**
(switching workspaces swaps tab sets) or one tree shared by the Workspaces center. The
recommended default is per-workspace tab trees keyed by workspace entry key, with the selected
workspace's tree mounted in the center.

Pane IDs for Workspaces must not collide with shell pane IDs:

- chat tab: `workspace-chat:<memberKey>` → adapter around existing `SessionTilePane`
- room tab: `workspace-room:<memberKey>` → `GroupChatWorkspace`

Register these panes with the Workspaces tree instance, not the global `paneMirror` that docks
into Chats' tree. `SessionTilePane` reuse should keep per-session view/composer/keep-alive state;
if session tiles are stored in the global `$sessionTiles`, add a small `surface`/scope field so
shell tile mirrors skip Workspaces-scoped entries.

### 4.5 Keep-alive and contributions

`KeepAlivePanes` currently has per-root placement state, but it reads global contribution/epoch
state. For multi-instance:

- each `KeepAlivePanes` instance filters contributions to pane IDs present in its own tree
- epochs and offscreen/parked state are instance-scoped
- no duplicate hosts for the same pane ID across trees
- native guests (webviews/terminals/previews) are never mounted twice

## 5. Migration plan

### M1 — Store factory + context, no behavior change

- Extract `createPaneTreeStore`; default singleton exports remain.
- Add `PaneTreeProvider`/`usePaneTree`.
- Convert renderer files to context reads.
- Existing Chats tests and runtime behavior must be unchanged.

### M2 — Scope helper state and keep-alive

- Move pane handlers, epochs, drag/drop, hidden/dismissed/collapsed/view-split state into the
  instance or context.
- Add keep-alive pane filtering per instance.
- Add isolation tests that mount two trees side by side.

### M3 — Workspaces tabs

- Add the Workspaces tree instance and persistence.
- Replace the single Workspaces center chat/room with a `PaneTreeProvider` + `LayoutTreeRoot`
  (Workspaces/basic mode without shell edit tools).
- Add Workspaces chat/room pane adapters and local pane registration.
- Remember selected workspace member/tab; close/remove tabs on member removal or workspace delete.

### M4 — Polish

- Compact tab picker for Workspaces if needed.
- Drag-to-dock/splits inside Workspaces once isolation is proven.
- Decide whether Workspaces tabs are restored per workspace or reset on switch.
- Cleanup of hidden tabs, streaming tabs, and room views on close/switch.

## 6. Acceptance criteria

- Activating, closing, reordering, splitting, or dragging a Workspaces tab changes only the
  Workspaces tree; Chats' `$layoutTree`, active group, hidden panes, drag state, and persisted
  layout remain unchanged.
- Switching tabs in Chats does not alter the Workspaces tree.
- Persisted Workspaces layout reloads independently from Chats' layout.
- Two trees can be mounted at once without duplicate keep-alive hosts, pane contributions, or native
  guest mounts.
- Existing Chats tab tests, render isolation tests, and persistence tests continue to pass.
- Workspaces chat tabs retain per-session transcript, streaming, composer, draft, and loading
  placeholder behavior; room tabs render `GroupChatWorkspace`.
- Closing/unmounting the Workspaces tree leaves no orphan hosts, listeners, pane closers, or
  session tile entries.

## 7. Relevant files

- `apps/desktop/src/components/pane-shell/tree/store.ts`
- `apps/desktop/src/components/pane-shell/tree/model.ts`
- `apps/desktop/src/components/pane-shell/tree/pane-handlers.ts`
- `apps/desktop/src/components/pane-shell/tree/parked-panes.ts`
- `apps/desktop/src/components/pane-shell/tree/store-route-collapse.ts`
- `apps/desktop/src/components/pane-shell/tree/store-view-splits.ts`
- `apps/desktop/src/components/pane-shell/tree/renderer/**`
- `apps/desktop/src/store/session-states.ts`
- `apps/desktop/src/app/chat/session-tile.tsx`
- `apps/desktop/src/app/chat/pane-mirror.ts`
- `apps/desktop/src/app/workspaces/index.tsx`
- `apps/desktop/src/app/workspaces/workspaces.css`
- `design/20261226-workspaces.md`

## 8. Risk investigation (2026-12-28)

Status: **abandoned for now.** The multi-instance tree refactor is not started. The investigation
found that the tree store is only one part of the coupling; pane identity, pane adoption,
keep-alive hosts, and session-tile ownership are all window-global and block a safe second tree.

### 8.1 Pane contribution inventory

Every pane registers into one global registry area, `area: 'panes'`:

| Pane | ID / prefix | Keep-alive host? |
|---|---|---|
| Core | `sessions`, `workspace`, `files`, `review`, `logs` | No |
| Core | `terminal` | **Yes** (`lifecycleKeepAlive: true`) |
| Plugin | `hermes-bots` panes (`pane`, `routines`) | No |
| SDK | `plugin-workspace:<key>` | No |
| Session tiles | `session-tile:<storedSessionId>` | No — inline in `TreeGroup` lifecycle LRU |
| Route/page tiles | `route-tile:<path>` | No |
| Preview/browser tiles | `preview-tile:<tabId>` | **Yes** — `lifecycleKeepAlive` + `retain` |

Long-lived native guests are therefore `terminal` and `preview-tile:*` (webviews/Browser pages),
including retained/offscreen preview starts. Session tiles do not use `KeepAlivePanes`, but their
tab state and lifecycle are global.

### 8.2 Global pane adoption would pull Workspaces panes into Chats

`components/pane-shell/tree/store.ts` calls `watchContributedPanes()` at boot, which runs
`registry.subscribe(adoptContributedPanes)`.

`adoptContributedPanes()` scans every `area: 'panes'` contribution and automatically docks each
one not already in the global `$layoutTree`, not dismissed, not parked, and not
`placement: 'floating'`.

Consequences if Workspaces registers `workspace-chat:<key>` / `workspace-room:<key>` as normal
`area: 'panes'` contributions:

- Chats would automatically adopt Workspaces panes into `$layoutTree` (and persist them).
- `registry.register` replaces same-ID entries globally; disposal removes the ID globally even
  when another tree still wants it.
- `syncStripTabToggles()` also subscribes to the global `'panes'` area.
- `treePanesWithPrefix(...)` pruning operates on the global Chats tree.

Using a separate area (e.g. `workspaces-panes`) avoids adoption, but every tree renderer
component is currently hardcoded to `useContributions('panes')`: `TreeGroup`, `TreeSplit`,
`KeepAlivePanes`, `NarrowOverlays`, and `FloatingPanes`. There is no per-contribution "do not
adopt" opt-out; `placement: 'floating'` only selects a different global renderer.

### 8.3 Keep-alive host conflicts

`KeepAlivePanes` already keeps per-root placement state (`PlacementContext`), which helps for
panes placed only in one tree. However it still reads global state:

- `useContributions('panes')` — all pane contributions
- `$offscreenStartPanes` — global set
- `$treePaneEpochs` — global reload epochs
- `$layoutEditMode`
- `$routeCollapsedPanes`
- `$collapsedTreeSides`
- `paneRootSide(paneId)` — reads the global root tree

Concrete failure: `paneMirror` calls `startTreePaneOffscreen(paneId)` for retained preview tabs.
Every mounted `KeepAlivePanes` root reads that global offscreen set and adds the pane to its own
placements, so two mounted roots would both mount a host for the same preview pane, duplicating
the webview/guest. A global `reloadTreePane` epoch bumps and remounts the pane in every host.
If both trees place the same pane ID, both mount it, causing duplicate transcript/composer or
native-guest mounts.

### 8.4 Session tile ownership is deliberately singleton

`$sessionTiles` holds one entry per `storedSessionId`. `openSessionTile` deduplicates and either
moves the existing tile or returns early; `watchSessionTiles` mirrors that global list into
`area: 'panes'` with prefix `session-tile:`. `closeSessionTile` reads global `$layoutTree` for
closed-tab history and removes the single tile entry; `closeAllOpenSessionTiles(paneId)` also
reads the global tree.

Reusing `SessionTilePane` in Workspaces has these failure modes:

- A second `paneMirror` over `$sessionTiles` would mirror Chats' existing tabs into Workspaces.
- Opening the same session in both surfaces shares one `SessionTile` and runtime.
  - Resume is mostly safe: `resumeTile` uses `singleFlightSessionResume(storedSessionId)` and a
    warm binding by stored ID.
  - Lifecycle is not: closing the tab from either tree calls `closeSessionTile` and removes the
    single tile entry, affecting both surfaces. `evictClosedTile` can drop runtime state while
    the other surface still shows it.
- Composer identity is derived from the session id: `ComposerScope.target` is
  `tile:${storedSessionId}` and the draft stash key uses the same durable session key. Two panes
  for the same session would share focus target and draft state.
- `TreeGroup` publishes parked session tiles via `setZoneParkedTiles(node.id, ...)` into a
  global union `$parkedTileStoredIds`; a session parked in one zone can be treated as unreferenced
  by the transcript cache even while visible elsewhere.

### 8.5 Additional global coupling

- `pane-handlers.ts` keeps global `paneClosers` / `paneOpeners` maps and `$panesWithCloser`.
- `parked-panes.ts` keeps global `$parkedTreePanes` / `$offscreenStartPanes`.
- `store.ts` keeps global drag/hover/drop, hidden/dismissed sets, epochs, collapsed sides,
  active preset, layout reset handlers, and visibility bindings.
- Shell-only root hooks (`useLayoutEditHotkey`, `trackActiveTreeGroup`, `publishWorkspaceGeometry`,
  route collapse, presets/zone editor) run for every `LayoutTreeRoot`.

### 8.6 Prerequisites before revisiting

Do not start the factory/context refactor until a spike proves all of the following:

1. **Adoption isolation** — a pane owned by the Workspaces tree is never considered by Chats'
   `adoptContributedPanes()`; disposing one tree's pane cannot remove another tree's contribution.
2. **Keep-alive isolation** — two roots mounted side by side mount exactly one host per offscreen
   start; epochs, collapsed sides, edit mode, and route collapse affect only the owning tree; no
   duplicate native guest is ever mounted.
3. **Session ownership decision** — either Workspaces owns separate surface-scoped tile entries
   (preferred: `surface: 'workspaces'` or its own tile store), or the design explicitly supports
   shared runtime with refcounted close/evict and per-pane composer target/draft keys.
4. **Composer/session collision test** — same session open in both surfaces keeps draft text,
   focus target, queue/reply key, close, resume, and transcript eviction independent or
   intentionally shared.

Until then, the safer delivery path for Workspaces chat tabs, if needed sooner, remains a
Workspaces-local tab deck + `SessionTilePane` under an explicit Workspaces surface scope rather
than mounting a second pane-shell layout tree.

