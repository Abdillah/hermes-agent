/**
 * Workspaces chat tile adapter (design/multi-instance-panetree.md M4): lets a stored session
 * register as a pane in the Workspaces pane-tree instance (`workspaces-tree-store.ts`), reusing
 * `SessionTilePane` for rendering and the M3 shared/refcounted session-tile runtime
 * (`store/session-states.ts`) for data ownership. No new chat-rendering or session-data code here
 * -- only registration plumbing so a second tree instance can host a real chat surface.
 *
 * `watchWorkspaceChatTiles` is started by the Workspaces page (`workspaces/pane-tree.ts`) and
 * mirrors only tiles carrying the Workspaces surface claim; Chats' own mirror filters to its
 * surface claim, so neither surface's panes leak into the other.
 */
import { computed } from 'nanostores'
import { Component, type ReactNode } from 'react'

import { discardWorkspaceDraft } from '@/app/workspaces/draft-chat'
import { workspacesTreeStore } from '@/components/pane-shell/tree/workspaces-tree-store'
import { SessionTabAgentName } from '@/components/session-tab-agent'
import {
  $sessionTiles,
  closeSessionTile,
  openSessionTile,
  type SessionTileWorkspaceScope,
  type TileDock
} from '@/store/session-states'

import { paneMirror } from './pane-mirror'
import { SessionTilePane, tileTitle } from './session-tile'

/** This adapter's claim on the shared session-tile runtime (M3) — distinct from Chats'
 *  `DEFAULT_TILE_SURFACE` (`'chats'`), so the two surfaces' open/close lifecycles never interfere. */
export const WORKSPACE_TILE_SURFACE = 'workspaces'

/** The anchor pane id every Workspaces tree carries as its main pane (the Workspaces primary
 *  chat/content hosts it; member tabs stack beside it in the same zone). */
export const WORKSPACE_ANCHOR_PANE = 'workspace'

/** Stored sessions currently open as a Workspaces-surface tile — a VIEW over the shared
 *  `$sessionTiles` list (M3), filtered to this surface's own open claim. */
export const $workspaceChatTiles = computed($sessionTiles, tiles =>
  tiles
    .filter(tile => (tile.openSurfaces ?? []).includes(WORKSPACE_TILE_SURFACE))
    .map(tile => ({ storedSessionId: tile.storedSessionId }))
)

/** Open a stored session as a Workspaces chat tile. Additive: a session already open in Chats (or
 *  any other surface) stays open there too — M3's refcounted surface claim. */
export function openWorkspaceChatTile(
  storedSessionId: string,
  dir: TileDock = 'center',
  anchor: string = WORKSPACE_ANCHOR_PANE,
  scope: SessionTileWorkspaceScope = { workspaceMode: 'sessions' }
): void {
  const existing = $sessionTiles.get().find(tile => tile.storedSessionId === storedSessionId)

  // The Workspaces pane is already open (the mirror owns its placement); clicking the member
  // again only focuses it in the view, never re-docks/moves the pane.
  if (existing && (existing.openSurfaces ?? []).includes(WORKSPACE_TILE_SURFACE)) {
    return
  }

  openSessionTile(storedSessionId, dir, anchor, null, scope, WORKSPACE_TILE_SURFACE)
}

/** Close a stored session's Workspaces tile. Only evicts the shared tile/transcript/draft once no
 *  surface (including Chats) still holds it open (M3). */
export function closeWorkspaceChatTile(storedSessionId: string): void {
  discardWorkspaceDraft(storedSessionId)
  closeSessionTile(storedSessionId, WORKSPACE_TILE_SURFACE)
}

class WorkspaceChatBodyBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    return this.state.failed ? <p className="workspaces-status">…</p> : this.props.children
  }
}

function WorkspaceChatPane({ primary = false, storedSessionId }: { primary?: boolean; storedSessionId: string }) {
  return (
    <div
      className="workspaces-center h-full"
      data-kind="chat"
      data-primary={primary || undefined}
      data-testid={primary ? 'workspace-primary-chat' : 'workspace-chat'}
    >
      <WorkspaceChatBodyBoundary>
        <SessionTilePane primary={primary} storedSessionId={storedSessionId} />
      </WorkspaceChatBodyBoundary>
    </div>
  )
}

/** The Workspaces primary `workspace` pane's chat body — an independent PrimaryChat wired to the
 *  selected workspace chat, never to Chats' global primary selection. */
export function WorkspacePrimaryChatPane({ storedSessionId }: { storedSessionId: string }) {
  return <WorkspaceChatPane primary storedSessionId={storedSessionId} />
}

/** Mirrors `$workspaceChatTiles` into the Workspaces instance's registry area
 *  (`workspacesTreeStore.paneArea`), namespaced `workspace-chat:<storedSessionId>` so it can never
 *  collide with Chats' `session-tile:<storedSessionId>` panes even though both may render the same
 *  underlying session. Call once (same convention as `watchSessionTiles`) when something starts
 *  consuming the Workspaces surface. */
export const watchWorkspaceChatTiles = paneMirror<{ storedSessionId: string }>({
  source: $workspaceChatTiles,
  key: tile => tile.storedSessionId,
  prefix: 'workspace-chat',
  // Members open as tabs in the Workspaces root zone, stacked beside the anchor slot.
  dir: () => 'center',
  anchor: () => WORKSPACE_ANCHOR_PANE,
  minWidth: '20rem',
  title: tileTitle,
  tabMeta: storedSessionId => <SessionTabAgentName sessionId={storedSessionId} title={tileTitle(storedSessionId)} />,
  render: storedSessionId => <WorkspaceChatPane storedSessionId={storedSessionId} />,
  close: closeWorkspaceChatTile,
  store: workspacesTreeStore
})
