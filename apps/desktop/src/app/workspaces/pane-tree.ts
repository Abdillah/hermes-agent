/**
 * Boot the Workspaces pane-tree instance (design/multi-instance-panetree.md M4). The tree mirrors
 * Chats' shell structure: a `sessions` sidebar zone, a `workspace` main zone hosting the primary
 * chat/room tabs, and a `workspace-inspector` right zone. It is isolated from Chats by its own
 * registry area, persistence keys, and sub-stores; this module registers its pane contributions,
 * declares the default split, and starts adoption + the chat/room pane mirrors. Idempotent.
 */
import { watchWorkspaceChatTiles } from '@/app/chat/workspace-chat-tile'
import { watchWorkspaceRoomTiles } from '@/app/chat/workspace-room-tile'
import { group, split } from '@/components/pane-shell/tree/model'
import { workspacesTreeStore } from '@/components/pane-shell/tree/workspaces-tree-store'
import { $sidebarOpen, setSidebarOpen } from '@/store/layout'

import {
  registerWorkspacesPanes,
  WORKSPACES_INSPECTOR_PANE,
  WORKSPACES_MAIN_PANE,
  WORKSPACES_SIDEBAR_PANE
} from './panes'

let initialized = false

export function initWorkspacesPaneTree(): void {
  if (initialized) {
    return
  }

  initialized = true
  registerWorkspacesPanes()
  workspacesTreeStore.declareDefaultTree(
    split(
      'row',
      [
        group([WORKSPACES_SIDEBAR_PANE], { id: 'grp-workspaces-sessions' }),
        group([WORKSPACES_MAIN_PANE], { id: 'grp-workspaces-main' }),
        group([WORKSPACES_INSPECTOR_PANE], { id: 'grp-workspaces-inspector' })
      ],
      [1, 3.4, 1.25],
      'workspaces-root'
    )
  )
  workspacesTreeStore.bindTreeSideVisibility('left', $sidebarOpen, setSidebarOpen)
  workspacesTreeStore.watchContributedPanes()
  watchWorkspaceChatTiles()
  watchWorkspaceRoomTiles()
}
