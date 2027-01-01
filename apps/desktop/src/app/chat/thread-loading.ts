import type { ChatMessage } from '@/lib/chat-messages'

export type ThreadLoadingState = 'response' | 'session'

export function lastVisibleMessageIsUser(messages: ChatMessage[]): boolean {
  // Allocation-free reverse scan — runs in a hot $messages computed.
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (!messages[i].hidden) {
      return messages[i].role === 'user'
    }
  }

  return false
}

export function threadLoadingState(
  loadingSession: boolean,
  busy: boolean,
  awaitingResponse: boolean,
  lastVisibleIsUser: boolean
): ThreadLoadingState | undefined {
  if (loadingSession) {
    return 'session'
  }

  if (busy && awaitingResponse && lastVisibleIsUser) {
    return 'response'
  }

  return undefined
}

/** Whether this surface is showing a session that must load/resume before sending.
 *  Workspaces' primary chat lives on `/workspaces` (no session in the URL), so a real
 *  selected session resumes there; an unsent Workspaces draft is renderer-only and must
 *  stay immediately usable instead of holding the session loader. */
export function chatRoutedSessionView({
  isPrimary,
  routedIsDraft = false,
  routedSessionId,
  selectedSessionId,
  selectedIsDraft
}: {
  isPrimary: boolean
  routedIsDraft?: boolean
  routedSessionId: null | string
  selectedSessionId: null | string
  selectedIsDraft: boolean
}): boolean {
  // A draft is renderer-only on either surface: the primary route carries no session id, and a
  // Workspaces draft tile's `routedSessionId` IS its synthetic draft id. Neither must load.
  if (routedIsDraft || selectedIsDraft) {
    return false
  }

  return Boolean(routedSessionId) || (isPrimary && Boolean(selectedSessionId))
}

export function routedSessionIsLoading({
  activeSessionId,
  knownHistory,
  messagesEmpty,
  resumeExhausted,
  routeSessionMismatch,
  routedSessionView
}: {
  activeSessionId: string | null
  knownHistory: boolean
  messagesEmpty: boolean
  resumeExhausted: boolean
  routeSessionMismatch: boolean
  routedSessionView: boolean
}): boolean {
  if (resumeExhausted || !routedSessionView) {
    return false
  }

  if (routeSessionMismatch) {
    return true
  }

  if (!messagesEmpty) {
    return false
  }

  // Brand-new routed drafts are empty on purpose. A session the list already
  // knows has history must keep the loader up until a display-authoritative
  // transcript arrives — including the unproven warm-cache hold, where the
  // runtime is bound but messages are still suppressed.
  return !activeSessionId || knownHistory
}
