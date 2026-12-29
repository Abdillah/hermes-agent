/**
 * Workspaces room tile adapter (design/multi-instance-panetree.md M4): registers a Workspace's
 * room member as a pane in the Workspaces pane-tree instance (`workspaces-tree-store.ts`) and
 * renders the existing `GroupChatWorkspace` surface inside it. Rooms are not session tiles, so
 * their small open-tile list lives here; each entry is keyed by the Workspace member key
 * (`workspace-room:<memberKey>`), keeping it isolated from every Chat pane in both trees.
 */
import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'

import { workspacesTreeStore } from '@/components/pane-shell/tree/workspaces-tree-store'
import { GroupChatWorkspace } from '@/plugins/hermes-bots/group-chat-view'

import { paneMirror } from './pane-mirror'
import { WORKSPACE_ANCHOR_PANE } from './workspace-chat-tile'

export interface WorkspaceRoomTile {
  /** Stable member identity (`workspaceMemberKey`). */
  key: string
  /** Canonical group key bound for this member. */
  roomKey: string
  /** Display title (updated when the member is reopened). */
  title: string
}

export const $workspaceRoomTiles = atom<WorkspaceRoomTile[]>([])

/** Pane id for a room member. The member key is a JSON tuple, so encode it: pane ids become
 *  `data-tree-tab` / selector values in the renderer and must stay CSS-selector-safe. */
export const workspaceRoomPaneId = (memberKey: string) => `workspace-room:${encodeURIComponent(memberKey)}`

/** Open (or refresh) a room member's Workspaces tab. */
export function openWorkspaceRoomTile(key: string, roomKey: string, title: string): void {
  const tiles = $workspaceRoomTiles.get()
  const existing = tiles.find(tile => tile.key === key)

  if (existing) {
    if (existing.roomKey === roomKey && existing.title === title) {
      return
    }

    $workspaceRoomTiles.set(tiles.map(tile => (tile.key === key ? { ...tile, roomKey, title } : tile)))

    return
  }

  $workspaceRoomTiles.set([...tiles, { key, roomKey, title }])
}

export function closeWorkspaceRoomTile(key: string): void {
  const tiles = $workspaceRoomTiles.get()

  if (tiles.some(tile => tile.key === key)) {
    $workspaceRoomTiles.set(tiles.filter(tile => tile.key !== key))
  }
}

export function clearWorkspaceRoomTiles(): void {
  if ($workspaceRoomTiles.get().length > 0) {
    $workspaceRoomTiles.set([])
  }
}

function WorkspaceRoomPane({ encodedKey }: { encodedKey: string }) {
  const tile = useStore($workspaceRoomTiles).find(candidate => encodeURIComponent(candidate.key) === encodedKey)

  if (!tile) {
    return null
  }

  return (
    <div className="workspaces-center h-full" data-kind="room">
      <GroupChatWorkspace
        group={tile.roomKey}
        inMainTab
        members={[]}
        onBack={() => closeWorkspaceRoomTile(tile.key)}
        origin="key"
        paneId={workspaceRoomPaneId(tile.key)}
        visible
      />
    </div>
  )
}

/** Mirrors `$workspaceRoomTiles` into the Workspaces instance's registry area
 *  (`workspacesTreeStore.paneArea`) as `workspace-room:<memberKey>` panes. Call once when the
 *  Workspaces surface starts (see `workspaces/pane-tree.ts`). */
export const watchWorkspaceRoomTiles = paneMirror<WorkspaceRoomTile>({
  source: $workspaceRoomTiles,
  key: tile => encodeURIComponent(tile.key),
  prefix: 'workspace-room',
  dir: () => 'center',
  anchor: () => WORKSPACE_ANCHOR_PANE,
  minWidth: '20rem',
  title: encodedKey =>
    $workspaceRoomTiles.get().find(tile => encodeURIComponent(tile.key) === encodedKey)?.title ??
    decodeURIComponent(encodedKey),
  render: encodedKey => <WorkspaceRoomPane encodedKey={encodedKey} />,
  close: encodedKey => closeWorkspaceRoomTile(decodeURIComponent(encodedKey)),
  store: workspacesTreeStore
})
