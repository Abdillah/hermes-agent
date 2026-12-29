import { useStore } from '@nanostores/react'
import { type ComponentProps, type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router'

import { $hiddenStripTabs, $hiddenTreePanes, setTreePaneHidden } from '@/components/pane-shell/tree/store'
import { setPaneRouteCollapsed } from '@/components/pane-shell/tree/store-route-collapse'
import { setSidebarOpen } from '@/store/layout'
import { $focusedChatsSessionIsTile } from '@/store/session-focus'
import { usePortalShell } from '@/store/shell-variant'
import { $signInFailed } from '@/store/visitor-access'
import { isAuxiliaryWindow } from '@/store/windows'

import { SimplifiedGlobalNav } from '../chat/sidebar/simplified-global-nav'
import { $widthClass } from '../redesign/breakpoints'
import { setChatToolsOffRoute } from '../redesign/chat-tool-panel'
import { appViewForPath, isOverlayView } from '../routes'
import { openShellSheet } from '../shell/shell-sheet'
import { ShellSheetController } from '../shell/shell-sheet-view'
import { useTitlebarHeight } from '../shell/use-touch-titlebar'

type Props = ComponentProps<typeof SimplifiedGlobalNav>

export function SimplifiedNavigationSurface(props: Props) {
  // Only the shell's own window gets the rail: a popped-out chat (`?win=secondary`) and a subagent
  // watch window (`?win=secondary&watch=1`) are one conversation, not the app, and the full portal
  // nav would strand them on a stage with no page to show.
  const enabled = usePortalShell() && !isAuxiliaryWindow()

  return enabled ? <NavigationWithChatSidebar {...props} /> : null
}

function NavigationWithChatSidebar(props: Props) {
  const { pathname } = useLocation()
  const focusedChat = useStore($focusedChatsSessionIsTile)
  const hiddenTabs = useStore($hiddenStripTabs)
  const hiddenPanes = useStore($hiddenTreePanes)
  // The sign-in recovery screen has the stage to itself (18732:33066). Only a docked sidebar: below
  // wide it is a sheet the band's menu opens, which the screen leaves be.
  const recovering = useStore($signInFailed)
  const wide = useStore($widthClass) === 'wide'
  const recoveryHoldsSidebar = recovering && wide
  const titlebarHeight = useTitlebarHeight()
  const view = appViewForPath(pathname)
  // Chats show the sidebar; workspace pages take the whole stage. A route overlay covers whichever
  // layout it opened over without changing it (route-cover.tsx), so closing it reveals that layout
  // instead of remounting it, and moving between overlays and pages never mounts a covered sidebar.
  const pageLayout = !focusedChat && view !== 'chat'
  const covering = isOverlayView(view)
  const [coveredPageLayout, setCoveredPageLayout] = useState(pageLayout)

  if (!covering && coveredPageLayout !== pageLayout) {
    setCoveredPageLayout(pageLayout)
  }

  const userHidden = hiddenTabs.has('sessions')
  const previousView = useRef(view)

  // Switching rails to Chats or Workspaces brings its sidebar back by default. A rail click on the
  // already-open destination still folds it through SimplifiedGlobalNav; only arriving from another
  // destination opts back in. On a wide window both panels share the docked sidebar; below wide,
  // Chats reveals its pane overlay and Workspaces opens the page sheet.
  // eslint-disable-next-line hermes-desktop/no-atom-mirrored-ref -- previous-view tracker for the rail-switch edge; lagging a render IS the contract
  useEffect(() => {
    const previous = previousView.current
    previousView.current = view

    if (previous === view) {
      return
    }

    if (view === 'chat') {
      setSidebarOpen(true)

      return
    }

    if (view === 'workspaces') {
      if ($widthClass.get() === 'wide') {
        setSidebarOpen(true)
      } else {
        openShellSheet('page')
      }
    }
  }, [view])

  // Route visibility is transient: it collapses the sidebar without unmounting it (so returning to
  // a chat is a flip, not a rebuild) and never touches the user's own hide preference.
  // The chat's tool panel follows the same layout: a page's right side is its own. The sign-in
  // recovery takes the sidebar the same way while up. The splashes do not: they point at the
  // navigation where it sits, and a sidebar that came and went under a row's hover moved the page.
  useLayoutEffect(() => {
    const offChat = covering ? coveredPageLayout : pageLayout
    setPaneRouteCollapsed('sessions', offChat || recoveryHoldsSidebar)
    setChatToolsOffRoute(offChat)
  }, [covering, coveredPageLayout, pageLayout, recoveryHoldsSidebar])
  useLayoutEffect(() => {
    setTreePaneHidden('sessions', userHidden)
  }, [userHidden, hiddenPanes])
  useLayoutEffect(
    () => () => {
      setPaneRouteCollapsed('sessions', false)
      setChatToolsOffRoute(false)
    },
    []
  )

  return (
    <div className="flex shrink-0" style={{ '--titlebar-height': `${titlebarHeight}px` } as CSSProperties}>
      <SimplifiedGlobalNav {...props} />
      <ShellSheetController />
    </div>
  )
}
