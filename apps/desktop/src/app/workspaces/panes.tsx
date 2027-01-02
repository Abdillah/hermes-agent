/**
 * Workspaces pane contributions — the Workspaces tree mirrors Chats' shell: a left `sessions`
 * sidebar pane, a main `workspace` pane hosting the independent primary chat/content, and a right
 * `workspace-inspector` pane. The Workspaces page owns the state; these pane bodies read the
 * current nodes from WorkspacesPaneContentContext so the tree can place them like any shell pane.
 */
import { createContext, type ReactNode, useContext } from 'react'

import { WORKSPACE_ANCHOR_PANE } from '@/app/chat/workspace-chat-tile'
import { developerToolSizing, registerDeveloperToolPanelWidthPane } from '@/app/redesign/developer-tool-panel'
import { usePaneVisible } from '@/components/pane-shell/pane-visibility'
import { workspacesTreeStore } from '@/components/pane-shell/tree/workspaces-tree-store'
import { registry } from '@/contrib/registry'
import { setSidebarOpen, SIDEBAR_DEFAULT_WIDTH, SIDEBAR_MAX_WIDTH } from '@/store/layout'

export const WORKSPACES_SIDEBAR_PANE = 'sessions'
export const WORKSPACES_MAIN_PANE = WORKSPACE_ANCHOR_PANE
export const WORKSPACES_INSPECTOR_PANE = 'workspace-inspector'

export interface WorkspacesPaneContent {
  sidebar: ReactNode
  main: ReactNode
  inspector: ReactNode
  mainTitle: string
  inspectorTitle: string
  /** Below wide, the sidebar stays the page's sheet; the tree pane body stays empty. */
  showSidebar: boolean
}

const DEFAULT_CONTENT: WorkspacesPaneContent = {
  sidebar: null,
  main: null,
  inspector: null,
  mainTitle: 'Workspaces',
  inspectorTitle: 'Details',
  showSidebar: false
}

const WorkspacesPaneContentContext = createContext<WorkspacesPaneContent>(DEFAULT_CONTENT)

export const WorkspacesPaneContentProvider = WorkspacesPaneContentContext.Provider

function useWorkspacesPaneContent(): WorkspacesPaneContent {
  return useContext(WorkspacesPaneContentContext)
}

function WorkspacesSidebarPane() {
  const { sidebar, showSidebar } = useWorkspacesPaneContent()

  if (!showSidebar) {
    return null
  }

  return (
    <div className="workspaces-sidebar-host h-full min-h-0 min-w-0" data-page-surface="">
      {sidebar}
    </div>
  )
}

function WorkspacesMainPane() {
  const visible = usePaneVisible()
  const { main } = useWorkspacesPaneContent()

  // Inactive panes stay mounted for the tree's lifecycle cache; mounting a chat slot only while
  // this pane is the visible active tab avoids a second ChatView for the same selected member.
  if (!visible) {
    return null
  }

  return <div className="workspaces-main-pane flex h-full min-h-0 min-w-0 flex-col">{main}</div>
}

function WorkspacesInspectorPane() {
  const visible = usePaneVisible()
  const { inspector } = useWorkspacesPaneContent()

  if (!visible || !inspector) {
    return null
  }

  return (
    <div className="workspaces-inspector-host h-full min-h-0 min-w-0" data-page-surface="">
      {inspector}
    </div>
  )
}

function WorkspacesMainTabTitle() {
  return <>{useWorkspacesPaneContent().mainTitle}</>
}

function WorkspacesInspectorTabTitle() {
  return <>{useWorkspacesPaneContent().inspectorTitle}</>
}

let registered = false

export function registerWorkspacesPanes(): void {
  if (registered) {
    return
  }

  registered = true

  // The Details inspector is the Workspaces surface's right sidebar: it shares Chats' right-panel
  // width (default, resize, double-click reset) instead of carrying an isolated fixed width.
  registerDeveloperToolPanelWidthPane(WORKSPACES_INSPECTOR_PANE)

  registry.registerMany([
    {
      area: workspacesTreeStore.paneArea,
      data: {
        placement: 'left',
        collapsible: true,
        hideOnly: true,
        dock: { pane: WORKSPACES_MAIN_PANE, pos: 'left' },
        dragCollapseBelow: 'var(--sessions-pane-collapse-width, 0px)',
        maxWidth: `var(--sessions-pane-max-width, ${SIDEBAR_MAX_WIDTH}px)`,
        minWidth: `var(--sessions-pane-min-width, ${SIDEBAR_DEFAULT_WIDTH}px)`,
        onDragCollapse: () => setSidebarOpen(false),
        width: `var(--sessions-pane-width, ${SIDEBAR_DEFAULT_WIDTH}px)`
      },
      id: WORKSPACES_SIDEBAR_PANE,
      render: () => <WorkspacesSidebarPane />,
      title: 'Workspaces'
    },
    {
      area: workspacesTreeStore.paneArea,
      data: {
        placement: 'main',
        tabHidden: true,
        uncloseable: true,
        minWidth: '22vw',
        tabTitle: () => <WorkspacesMainTabTitle />,
        tabTitleText: () => 'Workspaces'
      },
      id: WORKSPACES_MAIN_PANE,
      render: () => <WorkspacesMainPane />,
      title: 'Workspaces'
    },
    {
      area: workspacesTreeStore.paneArea,
      data: {
        placement: 'right',
        // Like Chats' right sidebar tools: a collapsible pane leaves the grid on a narrow
        // viewport and opens as an overlay sheet (tap-outside dismiss), so the chat keeps the
        // full width instead of being squeezed by the inspector.
        collapsible: true,
        dock: { pane: WORKSPACES_MAIN_PANE, pos: 'right' },
        ...developerToolSizing('17.5rem'),
        tabTitle: () => <WorkspacesInspectorTabTitle />,
        tabTitleText: () => 'Details',
        uncloseable: true
      },
      id: WORKSPACES_INSPECTOR_PANE,
      render: () => <WorkspacesInspectorPane />,
      title: 'Details'
    }
  ])
}
