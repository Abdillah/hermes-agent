import { describe, expect, it } from 'vitest'

import type { ChatMessage } from '@/lib/chat-messages'

import {
  chatRoutedSessionView,
  lastVisibleMessageIsUser,
  routedSessionIsLoading,
  threadLoadingState
} from './thread-loading'

function message(id: string, role: ChatMessage['role'], hidden = false): ChatMessage {
  return {
    id,
    role,
    parts: [{ type: 'text', text: `${role}:${id}` }],
    hidden
  }
}

describe('thread loading state', () => {
  it('returns session when routed session is still hydrating', () => {
    expect(threadLoadingState(true, true, true, false)).toBe('session')
  })

  it('returns response while awaiting an assistant reply to the last visible user message', () => {
    const messages = [message('u1', 'user'), message('a1', 'assistant', true)]

    expect(lastVisibleMessageIsUser(messages)).toBe(true)
    expect(threadLoadingState(false, true, true, lastVisibleMessageIsUser(messages))).toBe('response')
  })

  it('does not show response loading when the last visible message is not user-authored', () => {
    const messages = [message('u1', 'user'), message('a1', 'assistant')]

    expect(lastVisibleMessageIsUser(messages)).toBe(false)
    expect(threadLoadingState(false, true, true, lastVisibleMessageIsUser(messages))).toBeUndefined()
  })
})

describe('routedSessionIsLoading', () => {
  const base = {
    activeSessionId: 'runtime-1' as string | null,
    knownHistory: false,
    messagesEmpty: false,
    resumeExhausted: false,
    routeSessionMismatch: false,
    routedSessionView: true
  }

  it('keeps the session loader up when known history is held off the view', () => {
    expect(
      routedSessionIsLoading({
        ...base,
        knownHistory: true,
        messagesEmpty: true
      })
    ).toBe(true)
  })

  it('does not treat a brand-new empty routed draft as still loading', () => {
    expect(
      routedSessionIsLoading({
        ...base,
        messagesEmpty: true
      })
    ).toBe(false)
  })

  it('keeps a Workspaces draft chat usable instead of holding the session loader', () => {
    const routedSessionView = chatRoutedSessionView({
      isPrimary: true,
      routedSessionId: null,
      selectedSessionId: '__workspace_draft__:new',
      selectedIsDraft: true
    })

    expect(routedSessionView).toBe(false)
    expect(
      routedSessionIsLoading({
        ...base,
        activeSessionId: null,
        messagesEmpty: true,
        routedSessionView
      })
    ).toBe(false)
  })

  it('keeps a Workspaces draft tile usable instead of holding the session loader', () => {
    const draftId = '__workspace_draft__:tile'
    const routedSessionView = chatRoutedSessionView({
      isPrimary: false,
      routedIsDraft: true,
      routedSessionId: draftId,
      selectedSessionId: draftId,
      selectedIsDraft: true
    })

    expect(routedSessionView).toBe(false)
    expect(
      routedSessionIsLoading({
        ...base,
        activeSessionId: null,
        messagesEmpty: true,
        routedSessionView
      })
    ).toBe(false)
  })

  it('still loads a real selected Workspaces session on the /workspaces route', () => {
    const routedSessionView = chatRoutedSessionView({
      isPrimary: true,
      routedSessionId: null,
      selectedSessionId: 'stored-session',
      selectedIsDraft: false
    })

    expect(routedSessionView).toBe(true)
    expect(
      routedSessionIsLoading({
        ...base,
        activeSessionId: null,
        messagesEmpty: true,
        routedSessionView
      })
    ).toBe(true)
  })

  it('keeps tile views routed regardless of primary ownership', () => {
    expect(
      chatRoutedSessionView({
        isPrimary: false,
        routedSessionId: 'stored-tile',
        selectedSessionId: 'stored-tile',
        selectedIsDraft: false
      })
    ).toBe(true)
    expect(
      chatRoutedSessionView({
        isPrimary: false,
        routedSessionId: null,
        selectedSessionId: null,
        selectedIsDraft: false
      })
    ).toBe(false)
  })

  it('never raises the loader over a painted transcript through a reconnect or empty resume answer', () => {
    // resumeSession now keeps the rows (and leaves the runtime momentarily
    // unbound) for a same-chat re-resume; the thread must stay painted.
    expect(
      routedSessionIsLoading({
        ...base,
        activeSessionId: null,
        knownHistory: true,
        messagesEmpty: false,
        resumeExhausted: false
      })
    ).toBe(false)
  })
})
