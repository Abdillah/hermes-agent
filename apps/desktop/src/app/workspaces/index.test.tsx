// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type * as Nanostores from 'nanostores'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { SessionInfo } from '@/hermes'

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
  return { sessions, registry }
})

vi.mock('@/store/session', () => ({
  $sessions: seeded.sessions,
  sessionPinId: (row: { _lineage_root_id?: string | null; id: string }) => row._lineage_root_id ?? row.id
}))

vi.mock('@/store/connection-registry-state', () => ({ $connectionsRegistry: seeded.registry }))

afterEach(() => {
  cleanup()
  fake.reset()
})

function renderPage() {
  return render(
    <MemoryRouter>
      <WorkspacesView onClose={vi.fn()} />
    </MemoryRouter>
  )
}

describe('WorkspacesView', () => {
  it('lists workspaces for the selected owner with member counts', async () => {
    renderPage()
    expect(await screen.findByText('Launch')).toBeTruthy()
    expect(screen.getByText(/Ship Friday/)).toBeTruthy()
    expect(fake.calls.some(c => c.method === 'workspaces.list')).toBe(true)
  })

  it('entered view separates chats (agent-named) from rooms, ghosts included', async () => {
    renderPage()
    fireEvent.click(await screen.findByText('Launch'))
    // Resolved chat member shows agent label + title; ghost member shows resource id.
    expect(await screen.findByText('Launch research')).toBeTruthy()
    expect(screen.getAllByText('Maia').length).toBeGreaterThanOrEqual(2) // owner picker + member agent badge
    expect(screen.getByText('root-ghost')).toBeTruthy()
    // Room member in its own section (resolved to its live name).
    expect(screen.getByText('Local Room')).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'Remove' }).length).toBeGreaterThanOrEqual(3)
  })

  it('adding a chat sets owner goal state before filing membership with member_profile', async () => {
    renderPage()
    fireEvent.click(await screen.findByText('Launch'))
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
    fireEvent.click(await screen.findByText('Launch'))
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

  it('creates a workspace from the inline form', async () => {
    renderPage()
    await screen.findByText('Launch')
    fireEvent.change(screen.getByPlaceholderText('Launch prep'), { target: { value: 'Trip' } })
    fireEvent.change(screen.getByPlaceholderText(/working toward|pour|Ziel|objetivo|目指|努力|努力|целью|الهدف/), { target: { value: 'Book flights' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create workspace' }))
    await waitFor(() => expect(fake.calls.some(c => c.method === 'workspaces.create')).toBe(true))
    expect(await screen.findByText('Trip')).toBeTruthy()
  })
})
