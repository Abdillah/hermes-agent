// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { Tip } from './tooltip'

describe('Tip holdToShow', () => {
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('shows the title on a touch press-and-hold and swallows the release click', () => {
    vi.useFakeTimers()
    const onClick = vi.fn()

    render(
      <Tip holdToShow label="Stop">
        <button aria-label="Stop" onClick={onClick} type="button">
          stop
        </button>
      </Tip>
    )

    const button = screen.getByRole('button', { name: 'Stop' })

    fireEvent.pointerDown(button, { clientX: 5, clientY: 5, pointerType: 'touch' })
    expect(screen.queryByText('Stop')).toBeNull()

    act(() => {
      vi.advanceTimersByTime(450)
    })
    expect(screen.getByText('Stop')).toBeTruthy()

    fireEvent.pointerUp(button, { pointerType: 'touch' })
    fireEvent.click(button)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('still activates the button on a quick touch tap', () => {
    vi.useFakeTimers()
    const onClick = vi.fn()

    render(
      <Tip holdToShow label="Stop">
        <button aria-label="Stop" onClick={onClick} type="button">
          stop
        </button>
      </Tip>
    )

    const button = screen.getByRole('button', { name: 'Stop' })

    fireEvent.pointerDown(button, { pointerType: 'touch' })
    fireEvent.pointerUp(button, { pointerType: 'touch' })
    fireEvent.click(button)

    expect(onClick).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('Stop')).toBeNull()
    act(() => {
      vi.advanceTimersByTime(450)
    })
  })

  it('cancels the hold when the finger moves (scrolling)', () => {
    vi.useFakeTimers()
    const onClick = vi.fn()

    render(
      <Tip holdToShow label="Queue message">
        <button aria-label="Queue message" onClick={onClick} type="button">
          queue
        </button>
      </Tip>
    )

    const button = screen.getByRole('button', { name: 'Queue message' })
    fireEvent.pointerDown(button, { clientX: 5, clientY: 5, pointerType: 'touch' })
    fireEvent.pointerMove(button, { clientX: 40, clientY: 5, pointerType: 'touch' })
    act(() => {
      vi.advanceTimersByTime(450)
    })

    expect(screen.queryByText('Queue message')).toBeNull()
  })
})
