// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { resetMediaLoadSchedulerForTests, scheduleMediaWork } from './media-load-scheduler'

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('requestIdleCallback', undefined)
  resetMediaLoadSchedulerForTests()
})

afterEach(() => {
  resetMediaLoadSchedulerForTests()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('runs on-screen work first, one item at a time, and spaces starts apart', async () => {
  const starts: string[] = []
  const slow = scheduleMediaWork(async () => {
    starts.push('slow')
    return 'slow'
  }, 1)
  const fast = scheduleMediaWork(async () => {
    starts.push('fast')
    return 'fast'
  }, 0)

  await vi.advanceTimersByTimeAsync(0)
  expect(starts).toEqual(['fast'])
  expect(await fast.promise).toBe('fast')

  await vi.advanceTimersByTimeAsync(20)
  expect(starts).toEqual(['fast'])

  await vi.advanceTimersByTimeAsync(20)
  expect(starts).toEqual(['fast', 'slow'])
  expect(await slow.promise).toBe('slow')
})

it('pauses the queue while the page is scrolling and resumes after the scroll settles', async () => {
  const starts: string[] = []
  window.dispatchEvent(new Event('scroll'))
  const task = scheduleMediaWork(() => {
    starts.push('image')
    return 'image'
  })

  await vi.advanceTimersByTimeAsync(100)
  expect(starts).toEqual([])

  await vi.advanceTimersByTimeAsync(60)
  expect(starts).toEqual(['image'])
  expect(await task.promise).toBe('image')
})

it('cancels queued work without running it', async () => {
  const run = vi.fn(() => 'never')
  const queued = scheduleMediaWork(run, 1)
  const running = scheduleMediaWork(() => 'first', 0)

  await vi.advanceTimersByTimeAsync(0)
  queued.cancel()
  expect(await queued.promise).toBeNull()

  await vi.advanceTimersByTimeAsync(100)
  expect(run).not.toHaveBeenCalled()
  expect(await running.promise).toBe('first')
})
