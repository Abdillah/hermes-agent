import { $layoutEditMode } from '../edit-mode'

import { foregroundPaneTree } from './foreground'
import { type GroupNode } from './model'
import type { PaneTreeStore } from './store'

/** Is this zone on screen for the keyboard tab verbs (⌘W, ⌘1…⌘9, ⌃Tab)? The
 *  single visibility owner they share: a minimized zone, an empty one, or one
 *  whose side column is collapsed is off screen — unless layout edit mode is
 *  revealing collapsed sides. A stale `$activeTreeGroup` / `$hoveredTreeGroup`
 *  parked on such a zone must hand the key to the next rung, never switch or
 *  close tabs the user cannot see. */
export function isTreeZoneVisible(
  tree: PaneTreeStore,
  group: GroupNode,
  shown: readonly string[],
  displayed: string
): boolean {
  if (group.minimized || shown.length === 0) {
    return false
  }

  if ($layoutEditMode.get() && tree.supportsLayoutEdit) {
    return true
  }

  const side = tree.treeSideOfPane(displayed)

  return !(side && tree.$collapsedTreeSides.get().has(side))
}

/** A visible zone painting a real tab strip (≥2 shown tabs) — what ⌘1…⌘9 index. */
function isVisibleTabStrip(tree: PaneTreeStore, group: GroupNode): boolean {
  const shown = tree.shownPanesInGroup(group)

  return shown.length >= 2 && isTreeZoneVisible(tree, group, shown, tree.displayedPaneInGroup(group))
}

/** Shared target for tab-number hints and shortcut dispatch (⌘1…⌘9): the first
 *  of hovered / focused / workspace that is a visible tab strip. */
export function treeTabSlotTarget(tree: PaneTreeStore = foregroundPaneTree()): GroupNode | null {
  return tree.tabTargetGroup(group => isVisibleTabStrip(tree, group))
}

/** ⌘1…⌘9: activate the Nth *visible* tab of the target zone — the first of
 *  hovered / focused / workspace that is a visible tab strip (≥2 shown panes).
 *  Pointing at a lone pane, a minimized zone, or a collapsed side therefore
 *  still switches main's tabs instead of dead-ending. Returns the activated
 *  pane id — the caller needs to know when the slot landed on the workspace
 *  tab (a full page covering it must also route back to the chat) — or null
 *  so it falls back to its default (profile switch) when no zone qualifies. */
export function activateTreeTabSlot(slot: number, tree: PaneTreeStore = foregroundPaneTree()): null | string {
  const group = treeTabSlotTarget(tree)
  const panes = group ? tree.shownPanesInGroup(group) : []

  if (!group || slot < 1 || slot > panes.length) {
    return null
  }

  tree.activateTreePane(group.id, panes[slot - 1])

  return panes[slot - 1]
}

/** ⌃Tab / ⌃⇧Tab: cycle the target zone's *visible* tabs (wrapping) — the same
 *  zones ⌘1…⌘9 serve (chat / page / preview strips, the right side panel, the
 *  bottom tool panel), except a strip of only `hideOnly` chrome (the left
 *  sidebar's sessions / Bots): there ⌃Tab keeps meaning "recent session".
 *  Returns the activated pane id (see `activateTreeTabSlot` — landing on the
 *  workspace under a full page must route back to the chat), or null so the
 *  caller falls back to the recent-session switcher when no zone qualifies. */
export function cycleTreeTabInFocusedZone(
  direction: 1 | -1,
  tree: PaneTreeStore = foregroundPaneTree()
): null | string {
  const group = tree.tabTargetGroup(
    candidate =>
      isVisibleTabStrip(tree, candidate) && !tree.shownPanesInGroup(candidate).every(id => tree.isHideOnlyPane(id))
  )

  if (!group) {
    return null
  }

  const panes = tree.shownPanesInGroup(group)

  // Step from the tab the zone PAINTS — `group.active` may itself be hidden
  // (Files collapsed mid-cycle), and the zone then shows a stand-in chip.
  const idx = Math.max(0, panes.indexOf(tree.displayedPaneInGroup(group)))
  const nextId = panes[(idx + direction + panes.length) % panes.length]
  tree.activateTreePane(group.id, nextId)

  // No strip repair here: cycling needs two shown tabs, which is exactly when
  // auto shows a strip anyway. A zone the user deliberately set to `never`
  // must not be argued with by a keystroke that was only asked to change tabs.
  return nextId
}
