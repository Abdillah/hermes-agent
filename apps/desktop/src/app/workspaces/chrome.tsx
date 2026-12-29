import { createContext, type ReactNode, useContext } from 'react'

/** Page-owned chrome for the Workspaces tree's main-zone header (the equivalent of Chats'
 *  conversation header): a compact leading navigation control and the trailing Workspaces
 *  controls. Provided by WorkspacesView around its isolated LayoutTreeRoot so the shared zone
 *  header can render them in the same chat-bar row as the tabs/picker. */
export interface WorkspacesTreeChrome {
  leading: ReactNode
  tools: ReactNode
}

export const WorkspacesTreeChromeContext = createContext<WorkspacesTreeChrome | null>(null)

export function useWorkspacesTreeChrome(): WorkspacesTreeChrome | null {
  return useContext(WorkspacesTreeChromeContext)
}
