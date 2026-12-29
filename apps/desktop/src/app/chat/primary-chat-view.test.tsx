// @vitest-environment jsdom
import { useStore } from '@nanostores/react'
import { cleanup, render, screen } from '@testing-library/react'
import { atom } from 'nanostores'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createComposerAttachmentScope } from '@/store/composer'
import { $activeSessionId, $selectedStoredSessionId } from '@/store/session'

import { type ComposerScope, useComposerScope } from './composer/scope'
import { PrimaryChatSurface } from './primary-chat-view'
import { type SessionView, useSessionView } from './session-view'

import { type ChatViewProps } from './index'

vi.mock('./index', () => ({
  ChatView: ({ className }: ChatViewProps) => {
    const view = useSessionView()
    const scope = useComposerScope()
    const runtimeId = useStore(view.$runtimeId)
    const storedId = useStore(view.$storedId)

    return (
      <div
        className={className}
        data-kind={view.kind}
        data-runtime={runtimeId ?? ''}
        data-scope={scope.target}
        data-scope-session={scope.sessionKey ?? ''}
        data-stored={storedId ?? ''}
        data-testid="wired-chat-view"
      />
    )
  }
}))

function makeView(): SessionView {
  return {
    kind: 'primary',
    $runtimeId: atom('wired-runtime'),
    $storedId: atom('wired-stored'),
    $transcriptStoredId: atom('wired-stored'),
    $messages: atom([]),
    $busy: atom(false),
    $awaitingResponse: atom(false),
    $messagesEmpty: atom(true),
    $lastVisibleIsUser: atom(false),
    $turnStartedAt: atom(null),
    $cwd: atom('/wired'),
    $model: atom('wired-model'),
    $provider: atom('wired-provider'),
    $fast: atom(false),
    $reasoningEffort: atom(''),
    $reasoningEffortPending: atom(false),
    $reasoningEffortWire: atom('')
  }
}

const originalRuntime = $activeSessionId.get()
const originalStored = $selectedStoredSessionId.get()

afterEach(() => {
  cleanup()
  $activeSessionId.set(originalRuntime)
  $selectedStoredSessionId.set(originalStored)
})

describe('PrimaryChatSurface', () => {
  it('renders an explicitly wired instance without reading global primary selection', () => {
    $activeSessionId.set('global-runtime')
    $selectedStoredSessionId.set('global-stored')

    const view = makeView()
    const composerScope: ComposerScope = {
      $awaitingInput: atom(false),
      attachments: createComposerAttachmentScope(),
      $messages: view.$messages,
      sessionKey: 'wired-session',
      target: 'tile:wired'
    }
    const chatProps = { className: 'wired-chat' } as unknown as ChatViewProps

    render(<PrimaryChatSurface wiring={{ chatProps, composerScope, view }} />)

    const rendered = screen.getByTestId('wired-chat-view')
    expect(rendered.getAttribute('data-kind')).toBe('primary')
    expect(rendered.getAttribute('data-runtime')).toBe('wired-runtime')
    expect(rendered.getAttribute('data-stored')).toBe('wired-stored')
    expect(rendered.getAttribute('data-scope')).toBe('tile:wired')
    expect(rendered.getAttribute('data-scope-session')).toBe('wired-session')
    expect(rendered.className).toBe('wired-chat')

    // Wiring is read-only toward the window's global primary selection.
    expect($activeSessionId.get()).toBe('global-runtime')
    expect($selectedStoredSessionId.get()).toBe('global-stored')
  })

  it('requires either global actions or explicit wiring', () => {
    expect(() => render(<PrimaryChatSurface />)).toThrow('PrimaryChatSurface requires either `actions` or `wiring`')
  })
})
