/**
 * Layout tree renderer (root).
 *
 * - `split` -> flex row/column; 1px seams between siblings double as resize
 *   sashes (the seam IS the boundary — junction-owned, never doubled). See
 *   tree-split.tsx.
 * - `group` -> a ZONE: header strip (tabs when stacked, minimize chevron) +
 *   the active pane's content, resolved from the contribution registry
 *   (`area: 'panes'`). Empty zones exist only in editor-authored trees. See
 *   tree-group.tsx.
 *
 * Dragging is FancyZones-style (drag-session.ts): the LAYOUT STAYS FIXED and
 * every zone lights up as a whole-region drop target; dropping moves the pane
 * into that zone (joining its tab stack). Structure changes (splitting/merging/
 * resizing zones) belong to the zone editor, not the drag.
 *
 * This file owns only the composition: the recursive tree, the narrow-viewport
 * overlays, the edit palette, and the zone editor. The pieces live in sibling
 * modules — track-model (sizing), drag-session (drag), tree-split / tree-group
 * (nodes), layout-picker + edit-bar (edit mode), narrow-overlays.
 */

import { useStore } from '@nanostores/react'
import type { ReadableAtom } from 'nanostores'
import { type ReactNode, useEffect } from 'react'

import { useLayoutEditHotkey } from '../../edit-mode'
import { publishWorkspaceGeometry } from '../../geometry'
import { foregroundPaneTree, setForegroundPaneTree } from '../foreground'
import type { LayoutNode } from '../model'
import { defaultTreeStore, type PaneTreeStore } from '../store'
import { PaneTreeProvider, usePaneTree } from '../store-context'
import { useTabKeyHints } from '../tab-key-hint-state'
import { ZoneEditor } from '../zone-editor'

import { TreeEditBar } from './edit-bar'
import { FloatingPanes } from './floating-panes'
import { KeepAlivePanes } from './keep-alive-panes'
import { NarrowOverlays } from './narrow-overlays'
import { TreeNode } from './tree-node'

interface LayoutTreeRootProps {
  children?: ReactNode
  titlebar?: boolean
  /** The tree to draw when it differs from the saved one (a viewport's view of it, never written
   *  back). Its zones must keep the saved tree's group ids, so zone actions land on the saved tree. */
  view?: ReadableAtom<LayoutNode | null>
  /** The pane-tree instance this root renders. Defaults to the nearest `PaneTreeProvider`'s instance
   *  (or `defaultTreeStore`, the Chats instance, when none is mounted). Pass a different instance
   *  (e.g. `createPaneTreeStore({ layoutKeys: ... })`) to mount a second, independent pane tree --
   *  every descendant resolves THAT instance via the `PaneTreeProvider` this root establishes. */
  store?: PaneTreeStore
}

export function LayoutTreeRoot({ children, titlebar = false, view, store }: LayoutTreeRootProps) {
  const ambient = usePaneTree()
  const resolved = store ?? ambient
  const tree = useStore(view ?? resolved.$layoutTree)
  // Shell-root hooks (edit hotkey, tab hints, geometry publication, edit
  // chrome) belong to the default Chats tree only: a second mounted instance
  // must not duplicate window listeners or paint shell edit tools over its
  // surface. Per-instance zone tracking still runs for every root.
  const shellRoot = resolved === defaultTreeStore

  useLayoutEditHotkey(shellRoot)
  useTabKeyHints(shellRoot)
  // Track the interacted zone so ⌘W closes the right tab even when nothing is
  // DOM-focused.
  useEffect(() => resolved.trackActiveTreeGroup(), [resolved])
  // Shell-wide keyboard actions follow the surface being interacted with; a
  // secondary root becomes foreground on mount and restores Chats on unmount.
  useEffect(() => {
    if (!shellRoot) {
      setForegroundPaneTree(resolved)
    }

    return () => {
      if (!shellRoot && foregroundPaneTree() === resolved) {
        setForegroundPaneTree(defaultTreeStore)
      }
    }
  }, [resolved, shellRoot])
  // Publish --workspace-left/right so chrome (titlebar title) aligns to the
  // main pane's geometry in plain CSS.
  useEffect(() => {
    if (!shellRoot) {
      return
    }

    return publishWorkspaceGeometry()
  }, [shellRoot])

  return (
    <PaneTreeProvider store={resolved}>
      <div
        className="relative flex min-h-0 min-w-0 flex-1"
        data-slot="layout-tree"
        onFocusCapture={() => setForegroundPaneTree(resolved)}
        onPointerDownCapture={() => setForegroundPaneTree(resolved)}
      >
        {/* THE SEAM INVARIANT: boundaries are drawn by the tree (one sash
            hairline per seam) — content mounted in a zone must not paint its
            own edge chrome. App components (asides, the shadcn sidebar) carry
            edge borders + inset highlights for the OLD shell's geometry; this
            neutralizes all of them at the zone boundary, for every current and
            future pane, instead of per-pane class surgery. */}
        <style>{`
          [data-tree-group] :is(aside, [data-slot=sidebar]) {
            border-left-width: 0;
            border-right-width: 0;
            box-shadow: none;
          }
          /* Old-shell titlebar BANDS (chat's session header et al size to
             --titlebar-height, which is 0 inside zones): a zero-height band is
             non-functional but still paints its border-b — a stray hairline
             doubling the zone's top seam. Remove the band entirely. */
          [data-tree-group] header[class*="h-(--titlebar-height)"] {
            display: none;
          }
        `}</style>
        <KeepAlivePanes>
          {tree && (
            <TreeNode
              leftEdge={titlebar}
              node={tree}
              rightEdge={titlebar}
              root
              rootRow={tree.type === 'split' && tree.orientation === 'row'}
              topEdge={titlebar}
            />
          )}
          {tree && <NarrowOverlays />}
        </KeepAlivePanes>
        {tree && (
          <>
            {/* Non-tiling panes: fixed cards above the tree, outside every zone. */}
            <FloatingPanes />
            {shellRoot && (
              <>
                <TreeEditBar />
                <ZoneEditor />
              </>
            )}
            {children}
          </>
        )}
      </div>
    </PaneTreeProvider>
  )
}
