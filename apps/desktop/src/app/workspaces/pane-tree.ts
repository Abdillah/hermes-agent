/**
 * Boot the Workspaces pane-tree instance (design/multi-instance-panetree.md M4). The tree is a
 * sibling of Chats' `defaultTreeStore` with its own registry area, persistence keys, and
 * sub-stores; this module declares its root anchor zone, starts its pane-adoption subscription,
 * and starts the chat/room pane mirrors. Idempotent: the Workspaces page calls it on mount.
 */
import { watchWorkspaceChatTiles, WORKSPACE_ANCHOR_PANE } from '@/app/chat/workspace-chat-tile'
import { watchWorkspaceRoomTiles } from '@/app/chat/workspace-room-tile'
import { group } from '@/components/pane-shell/tree/model'
import { workspacesTreeStore } from '@/components/pane-shell/tree/workspaces-tree-store'

let initialized = false

export function initWorkspacesPaneTree(): void {
  if (initialized) {
    return
  }

  initialized = true
  workspacesTreeStore.declareDefaultTree(
    group([WORKSPACE_ANCHOR_PANE], { active: WORKSPACE_ANCHOR_PANE, id: 'workspaces-root' })
  )
  workspacesTreeStore.watchContributedPanes()
  watchWorkspaceChatTiles()
  watchWorkspaceRoomTiles()
}
