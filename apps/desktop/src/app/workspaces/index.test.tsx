// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type * as Nanostores from 'nanostores'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { $widthClass } from '@/app/redesign/breakpoints'
import { $shellSheet } from '@/app/shell/shell-sheet'
import type { SessionInfo } from '@/hermes'
import { en } from '@/i18n/en'
import type * as ConnectionRegistryStore from '@/store/connection-registry-state'
import { setSidebarOpen } from '@/store/layout'
import type * as SessionStore from '@/store/session'

import { WorkspacesView } from './index'

// Render test for the Workspaces page (design/20261226-workspaces.md M2): the
// gateway is a stateful in-memory fake implementing the workspaces.* surface,
// sessions/registry are seeded atoms, other-gateway rooms come from a mocked
// canonical registry, and takeover RPCs are captured in order.

interface FakeMember { kind: string; connection_id: string; profile: string; resource_id: string; added_at: number }
interface FakeWorkspace { id: string; slug: string; name: string; goal: string; archived: boolean; created_at: number; members: FakeMember[] }

const fake = vi.hoisted(() => {
  const calls: { via: string; method: string; params: Record<string, unknown> }[] = []
  let workspaces: FakeWorkspace[] = []
  let seq = 0
  const reset = () => {
    calls.length = 0
    seq = 0
    workspaces = [{
      id: 'w_launch', slug: 'launch', name: 'Launch', goal: 'Ship Friday', archived: false, created_at: 1,
      members: [
        { kind: 'chat', connection_id: 'inst-local', profile: 'default', resource_id: 'root-1', added_at: 1 },
        { kind: 'chat', connection_id: 'inst-missing', profile: 'ghost-agent', resource_id: 'root-ghost', added_at: 2 },
        { kind: 'room', connection_id: 'inst-local', profile: 'default', resource_id: 'room-1', added_at: 3 }
      ]
    }]
  }
  reset()
  const requestGatewayForAgent = vi.fn(async (_c: unknown, _p: unknown, method: string, params: Record<string, unknown> = {}) => {
    calls.push({ via: 'agent', method, params })
    switch (method) {
      case 'workspaces.list': return { workspaces }
      case 'workspaces.create': {
        const ws: FakeWorkspace = {
          id: `w_${++seq}`, slug: 'x', name: String(params.name ?? ''), goal: String(params.goal ?? ''),
          archived: false, created_at: 99, members: []
        }
        workspaces = [...workspaces, ws]
        return { workspace: ws }
      }
      case 'workspaces.update': {
        workspaces = workspaces.map(w => w.id === params.id ? { ...w, goal: String(params.goal ?? w.goal) } : w)
        return { workspace: workspaces.find(w => w.id === params.id) }
      }
      case 'workspaces.delete': {
        workspaces = workspaces.filter(w => w.id !== params.id)
        return { workspaces }
      }
      case 'workspaces.add_member': {
        workspaces = workspaces.map(w => w.id === params.id ? {
          ...w, members: [...w.members, {
            kind: String(params.kind), connection_id: String(params.connection_id),
            profile: String(params.member_profile), resource_id: String(params.resource_id), added_at: 5
          }]
        } : w)
        return { workspace: workspaces.find(w => w.id === params.id) }
      }
      case 'workspaces.remove_member': {
        workspaces = workspaces.map(w => w.id === params.id ? {
          ...w, members: w.members.filter(m =>
            !(m.kind === params.kind && m.connection_id === params.connection_id &&
              m.profile === params.member_profile && m.resource_id === params.resource_id))
        } : w)
        return { workspace: workspaces.find(w => w.id === params.id) }
      }
      case 'workspaces.set_member_goal': return {}
      case 'workspaces.clear_member_goal': return {}
      default: throw new Error(`unexpected rpc ${method}`)
    }
  })
  const canonicalGroupRequest = vi.fn(async (_route: unknown, method: string, params: Record<string, unknown> = {}) => {
    calls.push({ via: 'canonical', method, params })
    if (method === 'groups.state') { return { driver_status: { working: false } } }
    if (method === 'groups.log') { return { events: [], cursor: 0, latest_seq: 0, has_more: false, authority: { gateway_id: 'install:old', epoch: 1 } } }
    if (method === 'groups.replicate') { return { stored_seq: 0, caught_up: true } }
    if (method === 'groups.promote') { return { authority_gateway_id: 'install:inst-local', authority_epoch: 2 } }
    if (method === 'groups.demote') { return { idempotent: false } }
    return {}
  })
  return { calls, reset, requestGatewayForAgent, canonicalGroupRequest }
})

vi.mock('@/store/gateway', () => ({ requestGatewayForAgent: fake.requestGatewayForAgent }))

vi.mock('@/plugins/hermes-bots/canonical-groups', () => ({
  canonicalGroupRequest: fake.canonicalGroupRequest
}))

vi.mock('@/plugins/hermes-bots/group-chat-view', () => ({
  openGroupChat: vi.fn()
}))

vi.mock('@/plugins/hermes-bots/canonical-group-registry', () => ({
  useGatewayGroupRooms: () => [
    {
      binding: { connectionId: 'conn_homelab', profile: 'default', roomId: 'room-remote', roomName: 'Remote Room' },
      key: 'canonical:conn_homelab:default:room-remote',
      members: [],
      name: 'Remote Room',
      room: { room_id: 'room-remote', name: 'Remote Room', members: [] },
      updatedAt: 1
    },
    {
      binding: { connectionId: 'local', profile: 'default', roomId: 'room-1', roomName: 'Local Room' },
      key: 'canonical:local:default:room-1',
      members: [],
      name: 'Local Room',
      room: { room_id: 'room-1', name: 'Local Room', members: [] },
      updatedAt: 2
    }
  ]
}))

const STABLE_AGENTS_RESULT = {
  agents: [
    { id: 'a1', profile: 'default', label: 'Maia', connectionId: 'local', gateway: 'This device' },
    { id: 'a2', profile: 'researcher', label: 'Researcher', connectionId: 'conn_homelab', gateway: 'Homelab' }
  ],
  owner: 'local',
  sessionsByAgent: new Map()
}

vi.mock('@/app/chat/sidebar/use-simplified-agents', () => ({
  useSimplifiedAgents: () => STABLE_AGENTS_RESULT,
  agentOwner: (a: { connectionId: string | null; profile: string; targetProfile?: string }) => ({
    connectionId: a.connectionId, profile: a.targetProfile || a.profile
  })
}))

const seeded = vi.hoisted(() => {
  const { atom } = require('nanostores') as typeof Nanostores
  const sessions = atom<SessionInfo[]>([
    { id: 'ses-1', _lineage_root_id: 'root-1', profile: 'default', connection_id: 'local', title: 'Launch research', preview: '', source: 'desktop', started_at: 1, message_count: 3 } as SessionInfo,
    { id: 'ses-2', _lineage_root_id: 'root-2', profile: 'default', connection_id: 'local', title: 'Second chat', preview: '', source: 'desktop', started_at: 2, message_count: 1 } as SessionInfo
  ])
  const registry = atom({
    version: 1, primary: 'local', secureTokenStorage: false, tokenSet: false,
    connections: [
      { id: 'local', kind: 'local', label: 'This device', installId: 'inst-local', tokenPreview: null, tokenSet: false },
      { id: 'conn_homelab', kind: 'remote', label: 'Homelab', installId: 'inst-homelab', tokenPreview: null, tokenSet: true }
    ]
  })
  const connection = atom<null>(null)

  return { sessions, registry, connection }
})

vi.mock('@/store/session', async (importOriginal) => {
  const actual = await importOriginal<typeof SessionStore>()

  return {
    ...actual,
    $sessions: seeded.sessions,
    $connection: seeded.connection,
    sessionPinId: (row: { _lineage_root_id?: string | null; id: string }) => row._lineage_root_id ?? row.id
  }
})

vi.mock('@/store/connection-registry-state', async (importOriginal) => {
  const actual = await importOriginal<typeof ConnectionRegistryStore>()

  return { ...actual, $connectionsRegistry: seeded.registry }
})

afterEach(() => {
  cleanup()
  fake.reset()
  $shellSheet.set(null)
  $widthClass.set('wide')
  setSidebarOpen(true)
})

function renderPage() {
  return render(
    <MemoryRouter>
      <WorkspacesView onClose={vi.fn()} />
    </MemoryRouter>
  )
}

async function openLaunch() {
  fireEvent.click(await screen.findByRole('button', { name: 'Launch' }))
}

describe('WorkspacesView', () => {
  it('renders the standard overlay chrome with a working close button', async () => {
    const onClose = vi.fn()

    render(
      <MemoryRouter>
        <WorkspacesView onClose={onClose} />
      </MemoryRouter>
    )

    fireEvent.click(await screen.findByRole('button', { name: /close/i }))

    expect(onClose).toHaveBeenCalledOnce()
  })

  it('lists workspaces for the selected owner with member counts', async () => {
    renderPage()
    const row = await screen.findByRole('button', { name: 'Launch' })
    expect(row).toBeTruthy()
    expect(row.textContent).toContain('3')
    expect(await screen.findByText(/Ship Friday/)).toBeTruthy()
    expect(fake.calls.some(c => c.method === 'workspaces.list')).toBe(true)
  })

  it('entered view separates flat chats (each attributed to its agent) from rooms, ghosts included', async () => {
    const { container } = renderPage()
    await openLaunch()
    // Resolved chat member shows agent label + title; ghost member shows resource id + stored agent.
    expect(await screen.findByText('Launch research')).toBeTruthy()
    expect(screen.getAllByText('Maia').length).toBeGreaterThanOrEqual(2) // owner picker + member agent attribution
    expect(screen.getByText('root-ghost')).toBeTruthy()
    expect(screen.getByText('ghost-agent')).toBeTruthy()
    // Chats stay one flat list: no per-agent group headers.
    expect(container.querySelector('.workspaces-chat-group')).toBeNull()
    const sections = [...container.querySelectorAll<HTMLElement>('.workspaces-section')]
    const chatsSection = sections.find(section => within(section).queryByRole('button', { name: /Chats/ }))!
    const roomsSection = sections.find(section => within(section).queryByRole('button', { name: /Rooms/ }))!
    expect(within(chatsSection).getByText('Launch research')).toBeTruthy()
    expect(within(chatsSection).getByText('root-ghost')).toBeTruthy()
    expect(within(chatsSection).getByText('ghost-agent')).toBeTruthy()
    // Room members stay in their own section (resolved to their live name).
    expect(within(roomsSection).getByText('Local Room')).toBeTruthy()
    expect(within(roomsSection).queryByText('Launch research')).toBeNull()
    expect(screen.getAllByRole('button', { name: 'Remove' }).length).toBeGreaterThanOrEqual(3)
  })

  it('adding a chat sets owner goal state before filing membership with member_profile', async () => {
    renderPage()
    await openLaunch()
    fireEvent.click(await screen.findByRole('button', { name: 'Add a chat' }))
    const select = (await screen.findAllByRole('combobox'))[1]
    fireEvent.change(select, { target: { value: 'ses-2' } })
    await waitFor(() => expect(fake.calls.some(c => c.method === 'workspaces.add_member')).toBe(true))
    const methods = fake.calls.map(c => c.method)
    expect(methods.indexOf('workspaces.set_member_goal')).toBeLessThan(methods.indexOf('workspaces.add_member'))
    const add = fake.calls.find(c => c.method === 'workspaces.add_member')!
    expect(add.params).toMatchObject({ kind: 'chat', member_profile: 'default', resource_id: 'root-2', connection_id: 'inst-local' })
  })

  it('adding a remote room takes over authority before filing under the owner', async () => {
    renderPage()
    await openLaunch()
    fireEvent.click(await screen.findByRole('button', { name: 'Add a room' }))
    // Comboboxes: [0] owner select, [1] room picker (chat picker closed).
    const selects = await screen.findAllByRole('combobox')
    fireEvent.change(selects[selects.length - 1], { target: { value: 'room-remote' } })
    await waitFor(() => expect(fake.calls.some(c => c.method === 'workspaces.add_member')).toBe(true))
    const canonical = fake.calls.filter(c => c.via === 'canonical').map(c => c.method)
    expect(canonical).toEqual(['groups.state', 'groups.stop', 'groups.log', 'groups.replicate', 'groups.promote', 'groups.demote'])
    const add = fake.calls.find(c => c.method === 'workspaces.add_member')!
    expect(add.params).toMatchObject({ kind: 'room', connection_id: 'inst-local', resource_id: 'room-remote' })
  })

  it('creates a workspace from the sidebar action', async () => {
    renderPage()
    await screen.findByRole('button', { name: 'Launch' })
    fireEvent.click(screen.getByRole('button', { name: 'New workspace' }))
    fireEvent.change(screen.getByPlaceholderText('Launch prep'), { target: { value: 'Trip' } })
    fireEvent.change(screen.getByPlaceholderText(/working toward|pour|Ziel|objetivo|目指|努力|努力|целью|الهدف/), { target: { value: 'Book flights' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create workspace' }))
    await waitFor(() => expect(fake.calls.some(c => c.method === 'workspaces.create')).toBe(true))
    expect((await screen.findAllByText('Trip')).length).toBeGreaterThan(0)
  })

  it('toggles the sidebar panel from the overlay chrome at wide widths', async () => {
    const { container } = renderPage()
    await screen.findByRole('button', { name: 'Launch' })
    expect(container.querySelector('.page-sidebar-panel')).not.toBeNull()

    fireEvent.click(screen.getByRole('button', { name: en.simplifiedAgents.hidePanel }))
    expect(container.querySelector('.page-sidebar-panel')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: en.simplifiedAgents.showPanel }))
    expect(container.querySelector('.page-sidebar-panel')).not.toBeNull()
  })

  it('opens the page sidebar sheet from the compact navigation menu button', async () => {
    $widthClass.set('compact')
    const { container } = renderPage()
    await screen.findByText(/Ship Friday/)
    expect(container.querySelector('.page-sidebar-panel')).toBeNull()

    const menu = screen.getByRole('button', { name: en.simplifiedAgents.showPanel })
    expect(menu.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(menu)
    expect($shellSheet.get()).toBe('page')
    expect(await screen.findByRole('button', { name: 'Launch' })).toBeTruthy()
    expect(screen.getByRole('button', { name: en.simplifiedAgents.hidePanel }).getAttribute('aria-expanded')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: en.simplifiedAgents.hidePanel }))
    expect($shellSheet.get()).toBeNull()
    expect(container.querySelector('.page-sidebar-panel')).toBeNull()
  })

  it('toggles the sidebar sheet from the chrome toggle at medium widths', async () => {
    $widthClass.set('medium')
    const { container } = renderPage()
    await screen.findByText(/Ship Friday/)
    expect(container.querySelector('.page-sidebar-panel')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: en.simplifiedAgents.showPanel }))
    expect($shellSheet.get()).toBe('page')
    expect(await screen.findByRole('button', { name: 'Launch' })).toBeTruthy()
    expect(container.querySelector('.page-sidebar-panel')).not.toBeNull()

    fireEvent.click(screen.getByRole('button', { name: en.simplifiedAgents.hidePanel }))
    expect($shellSheet.get()).toBeNull()
    expect(container.querySelector('.page-sidebar-panel')).toBeNull()
  })
})
