import type { CollisionDetection, useSensors } from '@dnd-kit/core'
import { closestCenter, DndContext, type DragEndEvent, type DragStartEvent } from '@dnd-kit/core'
import { arrayMove, SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import type * as React from 'react'
import { useEffect, useRef } from 'react'

import { ESCAPE_PRIORITY, pushEscapeLayer } from '@/lib/escape-layers'

// Sidebar reordering is a strictly vertical list. The dragged item's transform
// is rendered Y-only in useSortableBindings (no x, no scale); this just stops
// dnd-kit's auto-scroll from dragging the rail — or the window — sideways when
// the pointer nears an edge, killing the horizontal "drag to valhalla".
const reorderAutoScroll = { threshold: { x: 0, y: 0.2 } }

// Small vertical overshoot past the first/last row keeps intentional edge
// reorders from snapping back, while clamping to the scroll viewport keeps
// off-screen rows scrolled behind headers from matching.
const VERTICAL_EDGE_SLACK_PX = 16

function verticalScrollClip(node: HTMLElement | null): { bottom: number; top: number } {
  let top = -Infinity
  let bottom = Infinity

  for (let el = node?.parentElement ?? null; el && el !== document.body; el = el.parentElement) {
    const { overflowY } = getComputedStyle(el)

    if (overflowY !== 'auto' && overflowY !== 'scroll') {
      continue
    }

    const rect = el.getBoundingClientRect()

    if (rect.height > 0) {
      top = Math.max(top, rect.top)
      bottom = Math.min(bottom, rect.bottom)
    }
  }

  return { bottom, top }
}

// A sideways carry belongs to the workspace's session drag, not this sortable
// list. closestCenter alone always finds a row, even several panes away.
const withinListClosestCenter: CollisionDetection = args => {
  const pointer = args.pointerCoordinates

  if (pointer) {
    let left = Infinity
    let top = Infinity
    let right = -Infinity
    let bottom = -Infinity

    // Keep closest-center sorting in the gaps between rows, but do not
    // nominate an over target outside the list's visible sidebar region.
    for (const rect of args.droppableRects.values()) {
      left = Math.min(left, rect.left)
      top = Math.min(top, rect.top)
      right = Math.max(right, rect.right)
      bottom = Math.max(bottom, rect.bottom)
    }

    if (left > right || top > bottom) {
      return []
    }

    const sampleNode = args.droppableContainers.find(container => container.node.current)?.node.current ?? null
    // Use the enclosing sidebar's horizontal span when present so drifting into
    // sidebar padding or scrollbar gutters does not abort vertical reordering,
    // while crossing into a workspace pane (LTR or RTL) cuts off immediately.
    const sidebarRect = sampleNode?.closest<HTMLElement>('[data-slot="sidebar"]')?.getBoundingClientRect()
    const minX = sidebarRect && sidebarRect.width > 0 ? sidebarRect.left : left
    const maxX = sidebarRect && sidebarRect.width > 0 ? sidebarRect.right : right
    const clip = verticalScrollClip(sampleNode)
    const minY = Math.max(top - VERTICAL_EDGE_SLACK_PX, clip.top)
    const maxY = Math.min(bottom + VERTICAL_EDGE_SLACK_PX, clip.bottom)

    if (pointer.x < minX || pointer.x > maxX || pointer.y < minY || pointer.y > maxY) {
      return []
    }
  }

  // Keyboard drags do not have pointer coordinates.
  return closestCenter(args)
}

// One self-contained, nesting-safe reorderable list. It owns its DndContext, so a
// drag only ever collides with THIS list's own items — drop it at any depth (repos,
// worktrees, sessions) and reordering "just works" without leaking into the lists
// around or inside it. Pair each item with useSortableBindings(id); the list reports
// the new id order and the caller persists it. This is the single generic primitive
// behind every reorderable surface in the sidebar.
export function ReorderableList({
  children,
  ids,
  onReorder,
  sensors
}: {
  children: React.ReactNode
  ids: string[]
  onReorder: (ids: string[]) => void
  sensors?: ReturnType<typeof useSensors>
}) {
  // Claim the app's drag Escape layer for the duration of a sidebar drag so Esc only cancels the drag (HADESK-169).
  const releaseEscapeRef = useRef<(() => void) | null>(null)

  const releaseDragEscape = () => {
    releaseEscapeRef.current?.()
    releaseEscapeRef.current = null
  }

  // dnd-kit rebuilds its sortable context, re-rendering every item, whenever `items` is a new
  // array: callers build `ids` per render, so hand it the same one until the order changes.
  const items = useRef(ids)

  if (ids.length !== items.current.length || ids.some((id, index) => id !== items.current[index])) {
    items.current = ids
  }

  // A list that goes away mid-drag (a search starts, the route changes) gives the Escape layer back.
  useEffect(() => () => releaseDragEscape(), [])

  const handleDragStart = (_: DragStartEvent) => {
    releaseDragEscape()
    releaseEscapeRef.current = pushEscapeLayer(ESCAPE_PRIORITY.drag)
  }

  const handleDragEnd = ({ activatorEvent, active, over: overItem }: DragEndEvent) => {
    releaseDragEscape()
    // dnd-kit only restores focus for keyboard drags; after a pointer drop the
    // browser leaves :focus on the grab handle, which keeps a focus-within
    // grabber/affordance reveal stuck "on". Drop that focus so the row returns
    // to its resting state once the pointer moves away.
    if (!(activatorEvent instanceof KeyboardEvent)) {
      ;(document.activeElement as HTMLElement | null)?.blur()
    }

    if (!overItem || active.id === overItem.id) {
      return
    }

    const from = ids.indexOf(String(active.id))
    const to = ids.indexOf(String(overItem.id))

    if (from >= 0 && to >= 0) {
      onReorder(arrayMove(ids, from, to))
    }
  }

  return (
    <DndContext
      autoScroll={reorderAutoScroll}
      collisionDetection={withinListClosestCenter}
      onDragCancel={releaseDragEscape}
      onDragEnd={handleDragEnd}
      onDragStart={handleDragStart}
      sensors={sensors}
    >
      <SortableContext items={items.current} strategy={verticalListSortingStrategy}>
        {children}
      </SortableContext>
    </DndContext>
  )
}

export function useSortableBindings(id: string) {
  const { attributes, isDragging, listeners, setNodeRef, transform, transition } = useSortable({ id })
  // The FULL handle (role/tabIndex + dnd-kit's keyboard and pointer
  // activators) belongs on the grabber only. Row shells forward just
  // `onPointerDown` from it: a keyboard activator on a container makes every
  // focused descendant control (the ⋯ menu button) arm a drag on Space, and
  // an armed KeyboardSensor then eats Space/Enter window-wide — the rename
  // dialog swallowed spaces (#83617).
  const dragHandleProps: React.HTMLAttributes<HTMLElement> = { ...attributes, ...listeners }

  return {
    dragging: isDragging,
    dragHandleProps,
    ref: setNodeRef,
    reorderable: true as const,
    style: {
      // Uniform vertical list: only ever translate on Y. Ignoring x and the
      // scaleX/scaleY that CSS.Transform.toString would emit keeps a dragged
      // group/row from drifting sideways or morphing its size mid-drag.
      transform: transform ? `translate3d(0px, ${transform.y}px, 0)` : undefined,
      transition: isDragging ? undefined : transition,
      willChange: isDragging ? 'transform' : undefined
    }
  }
}

/**
 * A row shell owns the presses that STARTED inside its own DOM, and nothing
 * else. React re-dispatches an event fired in a PORTAL along the REACT tree,
 * so a pointerdown on a dialog's input — `DialogContent` portals into `<body>`
 * — still arrives at the row shell that rendered the dialog, carrying a
 * `target` outside the row. Those presses belong to the dialog: selecting a
 * session title in the rename input must not arm a reorder or lift the row onto
 * the shared drag session (the pointer-side sibling of the Space leak #83617
 * fixed on the keyboard side). Gate the shell's own `onPointerDown` with this
 * BEFORE its `[data-reorder-handle], [data-row-actions]` exclusion — that
 * selector walks the DOM, where a portal's content has neither marker.
 */
export function shellOwnsPress(event: React.PointerEvent<HTMLElement>) {
  const target = event.target

  return target instanceof Node && event.currentTarget.contains(target)
}
