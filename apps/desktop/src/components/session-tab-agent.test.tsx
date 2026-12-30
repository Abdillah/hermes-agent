import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { registry } from '@/contrib'
import { CHAT_HEADER_IDENTITY_AREA, type ChatHeaderIdentityContribution } from '@/lib/chat-header-identity'
import { $fleetRoster } from '@/store/fleet-roster'
import { $profiles } from '@/store/profile'
import { $projectTree } from '@/store/project-tree'
import { $cronSessions, $messagingSessions, $sessions, $unlistedSessionOwnerRows } from '@/store/session'
import { $sessionTiles } from '@/store/session-states'
import type { ProfileInfo, SessionInfo } from '@/types/hermes'

import { SessionTabAgentName } from './session-tab-agent'

const profile = (name: string, displayName: string) => ({ display_name: displayName, name }) as unknown as ProfileInfo

const session = (id: string, profileName: string, title: string) =>
  ({ id, profile: profileName, title }) as unknown as SessionInfo

describe('the chat tab agent name', () => {
  let dispose: (() => void) | undefined

  beforeEach(() => {
    $profiles.set([])
    $sessions.set([])
    $cronSessions.set([])
    $messagingSessions.set([])
    $unlistedSessionOwnerRows.set([])
    $projectTree.set([])
    $fleetRoster.set(null)
    $sessionTiles.set([])
  })

  afterEach(() => {
    dispose?.()
    dispose = undefined
    cleanup()
    $profiles.set([])
    $sessions.set([])
    $cronSessions.set([])
    $messagingSessions.set([])
    $unlistedSessionOwnerRows.set([])
    $projectTree.set([])
    $fleetRoster.set(null)
    $sessionTiles.set([])
  })

  it('shows the owning agent name for a listed chat', () => {
    $profiles.set([profile('research', 'Researcher')])
    $sessions.set([session('s1', 'research', 'Plan the launch')])

    render(<SessionTabAgentName sessionId="s1" title="Plan the launch" />)

    expect(screen.getByText('Researcher')).toBeTruthy()
  })

  it('omits the name when it would repeat the tab title', () => {
    $profiles.set([profile('research', 'Researcher')])
    $sessions.set([session('s1', 'research', 'Researcher')])

    const { container } = render(<SessionTabAgentName sessionId="s1" title="Researcher" />)

    expect(container.textContent).toBe('')
  })

  it('prefers a contributed chat identity and names a canonical bot chat whose tab says Bot Chat', () => {
    const contribution: ChatHeaderIdentityContribution = {
      resolve: ({ sessionId }) =>
        sessionId === 'bot-chat' ? { connectionId: 'beta', profile: 'ada', title: 'Ada Lovelace' } : null
    }

    dispose = registry.register({ area: CHAT_HEADER_IDENTITY_AREA, data: contribution, id: 'test:tab-agent' })

    const { rerender } = render(<SessionTabAgentName sessionId="bot-chat" title="Bot Chat" />)

    expect(screen.getByText('Ada Lovelace')).toBeTruthy()

    rerender(<SessionTabAgentName sessionId="bot-chat" title="Ada Lovelace" />)

    expect(screen.queryByText('Ada Lovelace')).toBeNull()
  })
})
