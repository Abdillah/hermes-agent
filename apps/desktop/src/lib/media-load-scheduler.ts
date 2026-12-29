/**
 * Scroll-friendly media work queue.
 *
 * Transcript scrolling has to win the main thread. Reading/decoding a burst of
 * images at mount time does not: every mounted row used to start its own file
 * read/decode immediately, so a fast scroll over an image-heavy turn competed
 * with dozens of concurrent reads and decodes. Keep media preparation in one
 * slow, pausable queue instead: one item at a time, paused while any scroller
 * is moving, with a small gap between starts so a decode never lands in the
 * same frame as the next one.
 */

const SCROLL_QUIET_MS = 140
const MIN_START_GAP_MS = 40
const IDLE_TIMEOUT_MS = 600

interface QueuedWork<T> {
  cancelled: boolean
  priority: number
  reject: (reason?: unknown) => void
  resolve: (value: T | null) => void
  run: () => Promise<T> | T
}

export interface MediaWorkHandle<T> {
  /** Resolves with the task result, or null when cancelled before it started. */
  promise: Promise<T | null>
  cancel: () => void
}

const queue: QueuedWork<unknown>[] = []
let pumping = false
let pending: 'idle' | 'timer' | null = null
let timer: ReturnType<typeof setTimeout> | null = null
let scrollQuietUntil = 0
let nextStartAt = 0
let listenersInstalled = false

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

function markScrolling(): void {
  scrollQuietUntil = Math.max(scrollQuietUntil, now() + SCROLL_QUIET_MS)
}

function installScrollPause(): void {
  if (listenersInstalled || typeof window === 'undefined') {
    return
  }

  listenersInstalled = true
  window.addEventListener('scroll', markScrolling, { capture: true, passive: true })
  window.addEventListener('wheel', markScrolling, { capture: true, passive: true })
  window.addEventListener('touchmove', markScrolling, { capture: true, passive: true })
}

function scheduleNext(delay = 0): void {
  if (pending || pumping || queue.length === 0) {
    return
  }

  const wait = Math.max(delay, scrollQuietUntil - now(), nextStartAt - now(), 0)

  if (wait > 0) {
    pending = 'timer'
    timer = setTimeout(() => {
      pending = null
      timer = null
      pump()
    }, Math.ceil(wait))

    return
  }

  if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
    pending = 'idle'
    window.requestIdleCallback(
      () => {
        pending = null
        pump()
      },
      { timeout: IDLE_TIMEOUT_MS }
    )

    return
  }

  pending = 'timer'
  timer = setTimeout(() => {
    pending = null
    timer = null
    pump()
  }, 0)
}

function pump(): void {
  if (pumping) {
    return
  }

  const wait = Math.max(scrollQuietUntil - now(), nextStartAt - now(), 0)

  if (wait > 0) {
    scheduleNext(wait)

    return
  }

  while (queue.length > 0 && queue[0].cancelled) {
    queue.shift()!.resolve(null)
  }

  const job = queue.shift()

  if (!job) {
    return
  }

  pumping = true
  void Promise.resolve()
    .then(job.run)
    .then(
      result => {
        pumping = false
        job.resolve(job.cancelled ? null : result)
        nextStartAt = now() + MIN_START_GAP_MS
        scheduleNext()
      },
      error => {
        pumping = false
        if (job.cancelled) {
          job.resolve(null)
        } else {
          job.reject(error)
        }
        nextStartAt = now() + MIN_START_GAP_MS
        scheduleNext()
      }
    )
}

/** Queue one media read/decode. The task starts only while the page is not
 *  scrolling, one task at a time, and honours cancellation for unmounted rows.
 *  Lower `priority` numbers run first: on-screen images (0) jump ahead of the
 *  idle preload buffer around the viewport (1). */
export function scheduleMediaWork<T>(run: () => Promise<T> | T, priority = 1): MediaWorkHandle<T> {
  installScrollPause()

  const job: QueuedWork<T> = {
    cancelled: false,
    priority,
    reject: () => undefined,
    resolve: () => undefined,
    run
  }
  const promise = new Promise<T | null>((resolve, reject) => {
    job.resolve = resolve
    job.reject = reject
  })

  const queued = job as QueuedWork<unknown>
  const firstLowerPriority = queue.findIndex(candidate => candidate.priority > priority)

  if (firstLowerPriority === -1) {
    queue.push(queued)
  } else {
    queue.splice(firstLowerPriority, 0, queued)
  }

  scheduleNext()

  return {
    promise,
    cancel: () => {
      if (job.cancelled) {
        return
      }

      job.cancelled = true
      const index = queue.indexOf(job as QueuedWork<unknown>)

      if (index !== -1) {
        queue.splice(index, 1)
        job.resolve(null)

        if (queue.length === 0 && pending === 'timer' && timer !== null) {
          clearTimeout(timer)
          timer = null
          pending = null
        }
      }
    }
  }
}

/** Test seam: clear queued work and the scroll-pause clock between cases. */
export function resetMediaLoadSchedulerForTests(): void {
  if (timer !== null) {
    clearTimeout(timer)
    timer = null
  }

  queue.length = 0
  pumping = false
  pending = null
  scrollQuietUntil = 0
  nextStartAt = 0
}
