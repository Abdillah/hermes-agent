// @vitest-environment jsdom
import type * as PluginSdk from '@hermes/plugin-sdk'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { StableNavigateProvider } from '@/app/stable-navigate'
import { RootTooltipProvider } from '@/components/ui/tooltip'
import type { SessionInfo } from '@/hermes'
import { $portalChatScope } from '@/store/agent-sidebar-preferences'
import { $fleetRoster } from '@/store/fleet-roster'
import { previewInterfaceMode } from '@/store/interface-mode'
import { resetPortalAgentDrill } from '@/store/portal-agent-drill'
import { $activeSessionId, $connection, $gatewayState, $selectedStoredSessionId } from '@/store/session'
import { stubMenuDomApis } from '@/test/jsdom'

import type * as BotChatRow from '../simplified-bot-chat-row'
import { agentKey, type SimplifiedAgent } from '../use-simplified-agents'

import { deviceScopeKey } from './chat-scope'
import { useNewAgentOffers } from './new-agent-offers'
import { PortalAgentGroups } from './portal-agent-groups'

vi.mock('@hermes/plugin-sdk', async importOriginal => {
  const sdk = await importOriginal<typeof PluginSdk>()

  return { ...sdk, host: { ...sdk.host, requestProfile: async () => ({ profiles: [] }) } }
})
vi.mock('../simplified-bot-chat-row', async original => ({
  ...(await original<typeof BotChatRow>()),
  useBotModeLoaded: () => false
}))
vi.mock('@/app/shell/hooks/use-status-snapshot', () => ({
  useStatusSnapshot: () => ({
    inferenceStatus: { ready: true, source: 'probe' },
    statusSnapshot: null
  })
}))

const agent = (connectionId: string, profile: string): SimplifiedAgent => ({
  connectionId,
  gateway: connectionId === 'studio' ? 'Studio' : 'Lab box',
  id: JSON.stringify([connectionId, profile]),
  label: profile,
  profile
})

const AS = agent('studio', 'default')
const RESEARCH = agent('studio', 'research')
const OPS = agent('lab', 'ops')

function Groups({ query = '' }: { query?: string }) {
  const agents = [AS, RESEARCH, OPS]
  const sessionsByAgent = new Map<string, SessionInfo[]>(agents.map(one => [agentKey(one), [{} as SessionInfo]]))
  const list = { agents, owner: 'studio', sessionsByAgent }
  const newAgent = useNewAgentOffers(list)

  return (
    <MemoryRouter>
      <StableNavigateProvider>
        <RootTooltipProvider>
          <PortalAgentGroups
            agents={list}
            allSessions={[]}
            drillDown
            expanded={{}}
            newAgent={newAgent}
            onNewAgent={vi.fn()}
            onNewSessionSplit={vi.fn()}
            onOpenAgent={() => {}}
            onResumeSession={() => {}}
            onToggle={() => {}}
            pending={null}
            query={query}
            renderSessions={(_sessions, one) => (
              <button className="portal-session-row" type="button">
                {one.profile} chat
              </button>
            )}
            scrollRef={{ current: null }}
          />
        </RootTooltipProvider>
      </StableNavigateProvider>
    </MemoryRouter>
  )
}

beforeEach(() => {
  stubMenuDomApis()
  $portalChatScope.set('all')
  previewInterfaceMode('advanced')
  $activeSessionId.set(null)
  $selectedStoredSessionId.set(null)
  $gatewayState.set('open')
  $connection.set({ connectionId: 'studio' } as never)
  $fleetRoster.set({
    agents: [
      { connectionId: 'studio', profile: 'default' },
      { connectionId: 'studio', profile: 'research' },
      { connectionId: 'lab', profile: 'ops' }
    ],
    fetchedAt: Date.now(),
    sources: [
      { connectionId: 'studio', label: 'Studio', reachable: true },
      { connectionId: 'lab', label: 'Lab box', reachable: true }
    ]
  } as never)
})

afterEach(() => {
  cleanup()
  resetPortalAgentDrill()
  $portalChatScope.set(null)
  previewInterfaceMode(null)
  $activeSessionId.set(null)
  $selectedStoredSessionId.set(null)
  $connection.set(null)
  $fleetRoster.set(null)
  $gatewayState.set('idle')
})

it('starts at the device list only: no agents or sessions, and no fold carets', () => {
  const { container } = render(<Groups />)

  expect(screen.getByRole('button', { name: 'Studio' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Lab box' })).toBeTruthy()
  expect(screen.queryByText('default')).toBeNull()
  expect(screen.queryByText('default chat')).toBeNull()
  expect(container.querySelector('.portal-device-caret')).toBeNull()
  expect(container.querySelector('.portal-agent-collapse')).toBeNull()
})

it('drills device → agents → sessions with parent rows and chevron-left back navigation', () => {
  const { container } = render(<Groups />)

  fireEvent.click(screen.getByRole('button', { name: 'Studio' }))
  expect($portalChatScope.get()).toBe(deviceScopeKey('studio'))

  // Level 2: only Studio's agents, no sessions; the device is the parent row.
  expect(screen.getByRole('button', { name: 'Back to devices' }).querySelector('.portal-drill-chevron')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'default' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'research' })).toBeTruthy()
  expect(screen.queryByText('ops')).toBeNull()
  expect(screen.queryByText('default chat')).toBeNull()
  expect(screen.queryByText('research chat')).toBeNull()
  expect(container.querySelector('.portal-device-caret')).toBeNull()
  expect(container.querySelector('.portal-agent-collapse')).toBeNull()

  // Level 3: the chosen agent is the parent row, its sessions show, siblings do not.
  fireEvent.click(screen.getByRole('button', { name: 'default' }))
  expect($portalChatScope.get()).toBe(agentKey(AS))
  const parent = screen.getByRole('button', { name: 'Back to agents' })
  expect(parent.querySelector('.portal-drill-chevron')).toBeTruthy()
  expect(screen.getByText('default chat')).toBeTruthy()
  expect(screen.queryByText('research chat')).toBeNull()
  expect(container.querySelector('.portal-device-caret')).toBeNull()
  expect(container.querySelector('.portal-agent-collapse')).toBeNull()

  // Parent row returns one level: sessions → agents.
  fireEvent.click(parent)
  expect($portalChatScope.get()).toBe(deviceScopeKey('studio'))
  expect(screen.getByRole('button', { name: 'Back to devices' })).toBeTruthy()
  expect(screen.queryByText('default chat')).toBeNull()
  expect(screen.getByRole('button', { name: 'default' })).toBeTruthy()

  // Device parent row returns to the device list.
  fireEvent.click(screen.getByRole('button', { name: 'Back to devices' }))
  expect($portalChatScope.get()).toBe('all')
  expect(screen.getByRole('button', { name: 'Studio' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Back to devices' })).toBeNull()
})

it('keeps search flat across every level while a query is active', () => {
  render(<Groups query="chat" />)

  expect(screen.getByText('default chat')).toBeTruthy()
  expect(screen.getByText('research chat')).toBeTruthy()
  expect(screen.getByText('ops chat')).toBeTruthy()
})
