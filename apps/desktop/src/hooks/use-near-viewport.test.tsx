// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { useNearViewport } from './use-near-viewport'

const originalClientWidth = Object.getOwnPropertyDescriptor(globalThis.document.documentElement, 'clientWidth')

const viewportEntry = (target: Element, top: number): IntersectionObserverEntry =>
  ({
    boundingClientRect: { bottom: top + 100, left: 0, right: 100, top } as DOMRectReadOnly,
    intersectionRatio: 1,
    isIntersecting: true,
    target
  }) as IntersectionObserverEntry

let observer: {
  callback: IntersectionObserverCallback
  observed: Element[]
} | null = null

function Probe({ label }: { label: string }) {
  const { near, priority, ref } = useNearViewport()

  return <div data-near={String(near)} data-priority={priority} data-testid={label} ref={ref} />
}

beforeEach(() => {
  observer = null
  Object.defineProperty(globalThis.document.documentElement, 'clientWidth', { configurable: true, value: 1024 })
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      readonly observed: Element[] = []
      callback: IntersectionObserverCallback
      constructor(callback: IntersectionObserverCallback) {
        this.callback = callback
        observer = this
      }
      observe(element: Element) {
        this.observed.push(element)
      }
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return []
      }
    }
  )
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  if (originalClientWidth) {
    Object.defineProperty(globalThis.document.documentElement, 'clientWidth', originalClientWidth)
  }
})

it('waits for the preload window and tags on-screen frames ahead of the buffer', () => {
  render(
    <>
      <Probe label="visible" />
      <Probe label="buffer" />
    </>
  )

  expect(screen.getByTestId('visible').getAttribute('data-near')).toBe('false')
  expect(observer?.observed).toHaveLength(2)

  act(() => {
    observer?.callback(
      [viewportEntry(screen.getByTestId('visible'), 10), viewportEntry(screen.getByTestId('buffer'), 2200)],
      observer as unknown as IntersectionObserver
    )
  })

  expect(screen.getByTestId('visible').getAttribute('data-near')).toBe('true')
  expect(screen.getByTestId('visible').getAttribute('data-priority')).toBe('0')
  expect(screen.getByTestId('buffer').getAttribute('data-near')).toBe('true')
  expect(screen.getByTestId('buffer').getAttribute('data-priority')).toBe('1')
})
