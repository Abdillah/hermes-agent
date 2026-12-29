import { useCallback, useEffect, useRef, useState } from 'react'

/** Preload roughly two screens of transcript around the visible area. The load
 *  window is bounded and near the reader; fast wheel/touch travel can still
 *  arrive before a far image's slow read finishes, which is intentional — the
 *  media queue yields to scrolling instead of blocking it. */
export const NEAR_VIEWPORT_ROOT_MARGIN = '1600px 0px'
/** Transcript scrollers across both chat surfaces: ChatView/SessionTilePane panes and group rooms. */
export const NEAR_VIEWPORT_ROOT_SELECTOR = '[data-slot="aui_thread-viewport"], [data-room-transcript]'

export interface NearViewportOptions {
  enabled?: boolean
  rootMargin?: string
  rootSelector?: string
}

export interface NearViewportState {
  /** True once the element enters the preload buffer around the viewport. */
  near: boolean
  /** 0 = currently on screen, 1 = preload buffer only. The media queue runs
   *  on-screen work first so the buffer never delays what the reader sees. */
  priority: number
}

type NearCallback = (priority: number) => void

interface ObservationGroup {
  callbacks: Map<Element, NearCallback>
  observer: IntersectionObserver
}

// One observer per (scroll root, rootMargin), shared by every image/frame in
// the transcript. A transcript can mount hundreds of frames; per-image
// observers would register hundreds of nodes against the same root.
const groupsByRoot = new WeakMap<Element, Map<string, ObservationGroup>>()
const viewportGroups = new Map<string, ObservationGroup>()

function createGroup(root: Element | null, rootMargin: string): ObservationGroup {
  const callbacks = new Map<Element, NearCallback>()
  let observer: IntersectionObserver

  observer = new IntersectionObserver(
    entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting && entry.intersectionRatio <= 0) {
          continue
        }

        const callback = callbacks.get(entry.target)

        if (!callback) {
          continue
        }

        const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 0
        const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 0
        const rect = entry.boundingClientRect
        const onScreen = rect.bottom > 0 && rect.top < viewportHeight && rect.right > 0 && rect.left < viewportWidth

        callbacks.delete(entry.target)
        observer.unobserve(entry.target)
        callback(onScreen ? 0 : 1)
      }
    },
    { root, rootMargin }
  )

  return { callbacks, observer }
}

function groupFor(root: Element | null, rootMargin: string): ObservationGroup {
  if (root === null) {
    let group = viewportGroups.get(rootMargin)

    if (!group) {
      group = createGroup(null, rootMargin)
      viewportGroups.set(rootMargin, group)
    }

    return group
  }

  let byMargin = groupsByRoot.get(root)

  if (!byMargin) {
    byMargin = new Map()
    groupsByRoot.set(root, byMargin)
  }

  let group = byMargin.get(rootMargin)

  if (!group) {
    group = createGroup(root, rootMargin)
    byMargin.set(rootMargin, group)
  }

  return group
}

function releaseGroup(root: Element | null, rootMargin: string, group: ObservationGroup): void {
  if (root === null) {
    if (viewportGroups.get(rootMargin) === group) {
      viewportGroups.delete(rootMargin)
    }

    return
  }

  const byMargin = groupsByRoot.get(root)

  if (byMargin?.get(rootMargin) === group) {
    byMargin.delete(rootMargin)

    if (byMargin.size === 0) {
      groupsByRoot.delete(root)
    }
  }
}

function observeNear(element: Element, root: Element | null, rootMargin: string, onNear: NearCallback): () => void {
  const group = groupFor(root, rootMargin)

  group.callbacks.set(element, onNear)
  group.observer.observe(element)

  return () => {
    group.callbacks.delete(element)
    group.observer.unobserve(element)

    if (group.callbacks.size === 0) {
      group.observer.disconnect()
      releaseGroup(root, rootMargin, group)
    }
  }
}

/** True once the observed element comes within `rootMargin` of the viewport.
 *  Falls back to true where IntersectionObserver or a real layout viewport is
 *  unavailable (SSR, non-layout test DOMs): with no boxes to observe, deferring
 *  would never resolve. */
export function useNearViewport({
  enabled = true,
  rootMargin = NEAR_VIEWPORT_ROOT_MARGIN,
  rootSelector = NEAR_VIEWPORT_ROOT_SELECTOR
}: NearViewportOptions = {}) {
  const hasLayout = typeof document !== 'undefined' && document.documentElement.clientWidth > 0
  const supported = typeof IntersectionObserver !== 'undefined' && hasLayout
  const [state, setState] = useState<NearViewportState>(() => ({
    near: !enabled || !supported,
    priority: !supported ? 0 : 1
  }))
  const releaseRef = useRef<(() => void) | null>(null)

  const ref = useCallback(
    (node: HTMLElement | null) => {
      releaseRef.current?.()
      releaseRef.current = null

      if (!enabled || !supported || state.near || !node) {
        return
      }

      const root = rootSelector ? node.closest(rootSelector) : null
      releaseRef.current = observeNear(node, root, rootMargin, priority => {
        setState({ near: true, priority })
      })
    },
    [enabled, rootMargin, rootSelector, state.near, supported]
  )

  useEffect(() => {
    if (enabled && !supported) {
      setState({ near: true, priority: 0 })
    }
  }, [enabled, supported])

  useEffect(
    () => () => {
      releaseRef.current?.()
      releaseRef.current = null
    },
    []
  )

  return {
    near: !enabled || state.near,
    priority: enabled ? state.priority : 0,
    ref,
    supported
  }
}
