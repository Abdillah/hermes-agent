import { registry } from '@/contrib/registry'

import { $layoutEditRevealsHidden } from '../edit-mode'
import { $workspaceMode, $workspaceOwnerKey, workspaceScopeKey } from '../workspace-scope'

import { focusedGuestGroupId } from './focused-guest'
import { foregroundPaneTree } from './foreground'
import { collectGroups, findGroup, type GroupNode } from './model'
import { resolveDisplayedGroupPanes } from './renderer/strip-visibility'
import type { PaneTreeStore } from './store'
import { isTreeZoneVisible } from './tab-zone-target'

const paneData = (tree: PaneTreeStore, paneId: string): { placement?: string; uncloseable?: boolean } | undefined =>
  registry.getArea(tree.paneArea).find(c => c.id === paneId)?.data as
    | { placement?: string; uncloseable?: boolean }
    | undefined

function displayedForClose(tree: PaneTreeStore, group: { active?: string; panes: readonly string[] }) {
  const registered = registry.getArea(tree.paneArea)

  return resolveDisplayedGroupPanes(group, {
    hiddenPanes: tree.$hiddenTreePanes.get(),
    memoryKey: workspaceScopeKey($workspaceMode.get(), $workspaceOwnerKey.get()),
    narrow: tree.$narrowViewport.get(),
    paneFor: id => registered.find(c => c.id === id),
    revealsHidden: $layoutEditRevealsHidden.get() && tree.supportsLayoutEdit,
    routeCollapsed: tree.$routeCollapsedPanes.get()
  })
}

function isCloseableFocusedTab(tree: PaneTreeStore, paneId: string): boolean {
  if (!paneId || paneId === 'workspace' || tree.isHideOnlyPane(paneId)) {
    return false
  }

  // Any closeable pane closes; a pinned pane (`uncloseable: true`, e.g. Portal's
  // Overview) still closes via ⌘W when it owns a closer.
  return !paneData(tree, paneId)?.uncloseable || tree.$panesWithCloser.get().has(paneId)
}

/** The zone hosting a keyboard-focused `<webview>` guest, if any: a ⌘W
 *  arriving now was typed INSIDE that page and must close its tab, not the
 *  zone the pointer happens to rest over (#163609, see focused-guest.ts). */
function focusedGuestGroup(tree: PaneTreeStore): GroupNode | null {
  const layout = tree.$layoutTree.get()
  const groupId = focusedGuestGroupId()

  return layout && groupId ? findGroup(layout, groupId) : null
}

/** ⌘W target resolver — single owner across every pane zone (chat strips,
 *  preview/page zones, sidebars / Portal's side panel, bottom tool panels, and
 *  plugin panes).
 *
 *  A focused `<webview>` guest's zone wins first (see `focusedGuestGroup`).
 *  Otherwise reuses `tabTargetGroup` (hovered → focused → workspace) so ⌘W
 *  follows the exact same ladder as ⌘1…⌘9 and ⌃Tab. Both `'workspace'` and
 *  closeable panes are eligible targets: a hovered workspace claims ⌘W for
 *  `closeWorkspaceTab` instead of falling through to close a previously-focused
 *  split pane. Standing left chrome (`hideOnly`: sessions / Bots) and hidden,
 *  collapsed, or minimized zones are skipped. */
export function closeFocusedTreeTab(tree: PaneTreeStore = foregroundPaneTree()): boolean {
  const eligible = (candidate: GroupNode) => {
    const { activeId, shown } = displayedForClose(tree, candidate)

    if (!isTreeZoneVisible(tree, candidate, shown, activeId)) {
      return false
    }

    return activeId === 'workspace' || isCloseableFocusedTab(tree, activeId)
  }

  const guest = focusedGuestGroup(tree)
  const group = guest && eligible(guest) ? guest : tree.tabTargetGroup(eligible)

  if (!group) {
    return false
  }

  const { activeId: active } = displayedForClose(tree, group)

  if (!isCloseableFocusedTab(tree, active)) {
    return false
  }

  const side = tree.treeSideOfPane(active)
  const wasCollapsed = Boolean(side && tree.$collapsedTreeSides.get().has(side))
  tree.closeTabPane(active)

  // A pane closer that also drives a side-collapse toggle (e.g. Files) can
  // collapse the entire column even when sibling tabs remain shown in the same
  // or another non-minimized zone on that side. Undo only a collapse caused by
  // this close (never a user's pre-existing collapse in layout edit mode),
  // without calling `setTreeSideCollapsed(side, false)` (which would restore
  // dismissed panes).
  if (side && !wasCollapsed && tree.$collapsedTreeSides.get().has(side)) {
    const hasRemainingOnSide = collectGroups(tree.$layoutTree.get()).some(candidate => {
      if (candidate.minimized) {
        return false
      }

      const { shown } = displayedForClose(tree, candidate)

      return shown.some(id => id !== active && tree.treeSideOfPane(id) === side)
    })

    if (hasRemainingOnSide) {
      const collapsed = new Set(tree.$collapsedTreeSides.get())
      collapsed.delete(side)
      tree.$collapsedTreeSides.set(collapsed)
    }
  }

  return true
}
