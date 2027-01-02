// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type * as Nanostores from 'nanostores'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { WiringActions } from '@/app/contrib/types'
import { togglePageSidebar } from '@/app/overlays/page-sidebar'
import { $widthClass } from '@/app/redesign/breakpoints'
import { DEVELOPER_TOOL_PANEL_WIDTH } from '@/app/redesign/developer-tool-panel'
import { usePortalZoneHeader } from '@/app/redesign/portal-conversation-header'
import { $shellSheet } from '@/app/shell/shell-sheet'
import { allPaneIds } from '@/components/pane-shell/tree/model'
import { provideZoneHeader } from '@/components/pane-shell/tree/renderer/zone-header-provider'
import { defaultTreeStore } from '@/components/pane-shell/tree/store'
import { workspacesTreeStore } from '@/components/pane-shell/tree/workspaces-tree-store'
import { registry } from '@/contrib/registry'
import type { SessionInfo } from '@/hermes'
import { en } from '@/i18n/en'
import type * as ConnectionRegistryStore from '@/store/connection-registry-state'
import { setSidebarOpen } from '@/store/layout'
import { $projectsChangeTick, $sessionsChangeTick } from '@/store/live-sync'
import { $portalWorkspaceLastMember, $portalWorkspaceSelected } from '@/store/portal-workspaces'
import { $selectedStoredSessionId } from '@/store/session'
import type * as SessionStore from '@/store/session'
import { $sessionTiles } from '@/store/session-states'
import { $shellChoice } from '@/store/shell-variant'

import { $workspaceDrafts, completeWorkspaceDraft } from './draft-chat'
import { resetWorkspaceStoreForTests } from './store'

import { WorkspacesView } from './index'

provideZoneHeader(usePortalZoneHeader)

// Render test for the Workspaces page (design/20261226-workspaces.md): the
// gateway is a stateful in-memory fake implementing the workspaces.* surface
// per connection/device, sessions/registry are seeded atoms, rooms come from a
// mocked canonical registry, and takeover RPCs are captured in order.

interface FakeMember {
  kind: string
  connection_id: string
  profile: string
  resource_id: string
  added_at: number
}
interface FakeWorkspace {
  id: string
  slug: string
  name: string
  goal: string
  icon?: string | null
  color?: string | null
  archived: boolean
  created_at: number
  members: FakeMember[]
}

const fake = vi.hoisted(() => {
  const calls: { via: string; connection: string; profile: string; method: string; params: Record<string, unknown> }[] =
    []
  let local: FakeWorkspace[] = []
  let remote: FakeWorkspace[] = []
  let seq = 0
  const reset = () => {
    calls.length = 0
    seq = 0
    local = [
      {
        id: 'w_launch',
        slug: 'launch',
        name: 'Launch',
        goal: 'Ship Friday',
        archived: false,
        created_at: 1,
        members: [
          { kind: 'chat', connection_id: 'inst-local', profile: 'default', resource_id: 'root-1', added_at: 1 },
          {
            kind: 'chat',
            connection_id: 'inst-missing',
            profile: 'ghost-agent',
            resource_id: 'root-ghost',
            added_at: 2
          },
          { kind: 'room', connection_id: 'inst-local', profile: 'default', resource_id: 'room-1', added_at: 3 }
        ]
      }
    ]
    remote = [
      {
        id: 'w_remote',
        slug: 'remote',
        name: 'Remote Lab',
        goal: 'Ship from Homelab',
        archived: false,
        created_at: 2,
        members: []
      }
    ]
  }
  reset()
  const listFor = (connection: unknown) => (String(connection ?? 'local') === 'conn_homelab' ? remote : local)
  const setListFor = (connection: unknown, next: FakeWorkspace[]) => {
    if (String(connection ?? 'local') === 'conn_homelab') {
      remote = next
    } else {
      local = next
    }
  }
  const requestGatewayForAgent = vi.fn(
    async (connection: unknown, profile: unknown, method: string, params: Record<string, unknown> = {}) => {
      const connectionId = String(connection ?? 'local')
      calls.push({ via: 'agent', connection: connectionId, profile: String(profile ?? ''), method, params })
      const list = listFor(connection)
      switch (method) {
        case 'workspaces.list':
          return { workspaces: list }
        case 'workspaces.create': {
          const ws: FakeWorkspace = {
            id: `w_${++seq}`,
            slug: 'x',
            name: String(params.name ?? ''),
            goal: String(params.goal ?? ''),
            icon: typeof params.icon === 'string' ? params.icon : null,
            color: typeof params.color === 'string' ? params.color : null,
            archived: false,
            created_at: 99,
            members: []
          }
          setListFor(connection, [...list, ws])
          return { workspace: ws }
        }
        case 'workspaces.update': {
          let updated: FakeWorkspace | undefined
          const next = list.map(w => {
            if (w.id !== params.id) {
              return w
            }
            updated = {
              ...w,
              ...(params.name !== undefined ? { name: String(params.name) } : {}),
              ...(params.goal !== undefined ? { goal: String(params.goal) } : {}),
              ...(params.icon !== undefined ? { icon: String(params.icon) || null } : {}),
              ...(params.color !== undefined ? { color: String(params.color) || null } : {})
            }
            return updated
          })
          setListFor(connection, next)
          return { workspace: updated }
        }
        case 'workspaces.delete': {
          const next = list.filter(w => w.id !== params.id)
          setListFor(connection, next)
          return { workspaces: next }
        }
        case 'workspaces.add_member': {
          let updated: FakeWorkspace | undefined
          const next = list.map(w => {
            if (w.id !== params.id) {
              return w
            }
            updated = {
              ...w,
              members: [
                ...w.members,
                {
                  kind: String(params.kind),
                  connection_id: String(params.connection_id),
                  profile: String(params.member_profile),
                  resource_id: String(params.resource_id),
                  added_at: 5
                }
              ]
            }
            return updated
          })
          setListFor(connection, next)
          return { workspace: updated }
        }
        case 'workspaces.remove_member': {
          let updated: FakeWorkspace | undefined
          const next = list.map(w => {
            if (w.id !== params.id) {
              return w
            }
            updated = {
              ...w,
              members: w.members.filter(
                m =>
                  !(
                    m.kind === params.kind &&
                    m.connection_id === params.connection_id &&
                    m.profile === params.member_profile &&
                    m.resource_id === params.resource_id
                  )
              )
            }
            return updated
          })
          setListFor(connection, next)
          return { workspace: updated }
        }
        case 'workspaces.set_member_goal':
          return {}
        case 'workspaces.clear_member_goal':
          return {}
        default:
          throw new Error(`unexpected rpc ${method}`)
      }
    }
  )
  const canonicalGroupRequest = vi.fn(async (_route: unknown, method: string, params: Record<string, unknown> = {}) => {
    calls.push({ via: 'canonical', connection: '', profile: '', method, params })
    if (method === 'groups.state') {
      return { driver_status: { working: false } }
    }
    if (method === 'groups.log') {
      return {
        events: [],
        cursor: 0,
        latest_seq: 0,
        has_more: false,
        authority: { gateway_id: 'install:old', epoch: 1 }
      }
    }
    if (method === 'groups.replicate') {
      return { stored_seq: 0, caught_up: true }
    }
    if (method === 'groups.promote') {
      return { authority_gateway_id: 'install:inst-local', authority_epoch: 2 }
    }
    if (method === 'groups.demote') {
      return { idempotent: false }
    }
    return {}
  })
  const bindGatewayGroupRoom = vi.fn(
    (room: { binding: { connectionId: string; profile: string }; room: { room_id: string } }) =>
      `canonical:${room.binding.connectionId}:${room.binding.profile}:${room.room.room_id}`
  )
  const setLocal = (next: FakeWorkspace[]) => {
    local = next
  }
  return { bindGatewayGroupRoom, calls, canonicalGroupRequest, requestGatewayForAgent, reset, setLocal }
})

vi.mock('@/store/gateway', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  requestGatewayForAgent: fake.requestGatewayForAgent
}))
vi.mock('@/app/chat/primary-chat-view', () => ({
  PrimaryChatSurface: ({
    wiring
  }: {
    wiring?: { view?: { $storedId?: { get: () => null | string }; kind?: string } }
  }) => (
    <div
      data-chat-surface=""
      data-testid="primary-chat-surface"
      data-view-kind={wiring?.view?.kind}
      data-view-stored={wiring?.view?.$storedId?.get() ?? ''}
      data-wired={wiring ? '' : undefined}
    />
  )
}))

vi.mock('@/plugins/hermes-bots/canonical-groups', () => ({
  canonicalGroupRequest: fake.canonicalGroupRequest
}))

vi.mock('@/plugins/hermes-bots/group-chat-view', () => ({
  GroupChatWorkspace: ({ group }: { group: string }) => <div data-group={group} data-testid="workspace-room" />
}))

vi.mock('@/plugins/hermes-bots/canonical-group-registry', () => ({
  bindGatewayGroupRoom: fake.bindGatewayGroupRoom,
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
  useSimplifiedOwner: () => null,
  agentOwner: (a: { connectionId: string | null; profile: string; targetProfile?: string }) => ({
    connectionId: a.connectionId,
    profile: a.targetProfile || a.profile
  }),
  agentKey: (a: { connectionId: string | null; profile: string; targetProfile?: string }) =>
    JSON.stringify([a.connectionId ?? null, a.targetProfile || a.profile]),
  sessionAgentKey: (row: SessionInfo, owner: string | null) =>
    JSON.stringify([row.connection_id || owner, row.profile || 'default'])
}))

const groupDialog = vi.hoisted(() => ({
  props: null as null | {
    onClose: () => void
    onCreated?: (
      group: string,
      origin: 'key' | 'name',
      created?: { binding: { connectionId: string; profile: string; roomId: string; roomName: string }; room: unknown }
    ) => void
  }
}))

vi.mock('@/plugins/hermes-bots/create-dialog', () => ({
  CreateGroupChatDialog: (props: NonNullable<typeof groupDialog.props>) => {
    groupDialog.props = props

    return <div data-testid="create-group-dialog" />
  }
}))

const listAllProfileSessions = vi.hoisted(() => vi.fn())

vi.mock('@/hermes', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  listAllProfileSessions
}))

const seeded = vi.hoisted(() => {
  const { atom } = require('nanostores') as typeof Nanostores
  const sessions = atom<SessionInfo[]>([
    {
      id: 'ses-1',
      _lineage_root_id: 'root-1',
      profile: 'default',
      connection_id: 'local',
      title: 'Launch research',
      preview: '  Research launch plan  ',
      source: 'desktop',
      started_at: 1,
      message_count: 3
    } as SessionInfo,
    {
      id: 'ses-2',
      _lineage_root_id: 'root-2',
      profile: 'default',
      connection_id: 'local',
      title: 'Second chat',
      preview: '',
      source: 'desktop',
      started_at: 2,
      message_count: 1
    } as SessionInfo
  ])
  const registry = atom({
    version: 1,
    primary: 'local',
    secureTokenStorage: false,
    tokenSet: false,
    connections: [
      {
        id: 'local',
        kind: 'local',
        label: 'This device',
        installId: 'inst-local',
        tokenPreview: null,
        tokenSet: false
      },
      {
        id: 'conn_homelab',
        kind: 'remote',
        label: 'Homelab',
        installId: 'inst-homelab',
        tokenPreview: null,
        tokenSet: true
      }
    ]
  })
  const connection = atom<null>(null)

  return { sessions, registry, connection }
})

vi.mock('@/store/session', async importOriginal => {
  const actual = await importOriginal<typeof SessionStore>()

  return {
    ...actual,
    $sessions: seeded.sessions,
    $connection: seeded.connection,
    sessionPinId: (row: { _lineage_root_id?: string | null; id: string }) => row._lineage_root_id ?? row.id
  }
})

vi.mock('@/store/connection-registry-state', async importOriginal => {
  const actual = await importOriginal<typeof ConnectionRegistryStore>()

  return { ...actual, $connectionsRegistry: seeded.registry }
})

beforeEach(() => {
  resetWorkspaceStoreForTests()
  $shellChoice.set(true)
  $portalWorkspaceSelected.set(null)
  $portalWorkspaceLastMember.set({})
  $shellSheet.set(null)
  $widthClass.set('wide')
  setSidebarOpen(true)
  listAllProfileSessions.mockReset()
  listAllProfileSessions.mockResolvedValue({ sessions: [] })
})

afterEach(() => {
  cleanup()
  resetWorkspaceStoreForTests()
  $workspaceDrafts.set([])
  fake.reset()
  $shellSheet.set(null)
  $widthClass.set('wide')
  setSidebarOpen(true)
  $shellChoice.set(null)
  $portalWorkspaceSelected.set(null)
  $portalWorkspaceLastMember.set({})
  groupDialog.props = null
  seeded.sessions.set(seeded.sessions.get().filter(row => !row.id.startsWith('new-chat-')))
})

function renderPage(overrides: Partial<WiringActions> = {}) {
  const actions = {
    openWorkspaceChat: vi.fn(async () => undefined),
    ...overrides
  } as unknown as WiringActions
  const view = render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <WorkspacesView actions={actions} />
      </QueryClientProvider>
    </MemoryRouter>
  )
  return { actions, ...view }
}

async function openSwitcher() {
  const trigger = await screen.findByRole('button', { name: /^Workspaces: / })
  fireEvent.pointerDown(trigger, { button: 0, pointerType: 'mouse' })
  return trigger
}

function selectOptionNames(select: HTMLElement): (string | null)[] {
  return within(select)
    .getAllByRole('option')
    .map(option => option.textContent)
}

function chooseOption(select: HTMLElement, name: string) {
  const option = within(select).getByRole('option', { name }) as HTMLOptionElement
  fireEvent.change(select, { target: { value: option.value } })
}

function compactNavButton(container: HTMLElement): HTMLElement {
  const button = container.querySelector<HTMLElement>('[data-slot="compact-nav-toggle"]')

  expect(button).not.toBeNull()

  return button!
}

function tabIds(container: HTMLElement): (string | null)[] {
  return [...container.querySelectorAll('[data-tree-tab]')].map(el => el.getAttribute('data-tree-tab'))
}

function closePaneTab(container: HTMLElement, paneId: string) {
  const tab = container.querySelector<HTMLElement>(`[data-tree-tab="${paneId}"]`)

  expect(tab).not.toBeNull()
  const button = tab!.querySelector<HTMLElement>('[data-slot="pane-tab-close"] button')

  expect(button).not.toBeNull()
  fireEvent.click(button!)
}

describe('WorkspacesView', () => {
  it('renders as a first-class page without overlay chrome or a dismissive close button', async () => {
    const actions = { openWorkspaceChat: vi.fn(async () => undefined) } as unknown as WiringActions

    const { container } = render(
      <MemoryRouter>
        <WorkspacesView actions={actions} />
      </MemoryRouter>
    )

    await screen.findByRole('button', { name: /^Workspaces: Launch/ })
    expect(container.querySelector('[data-overlay-surface]')).toBeNull()
    expect(screen.queryByRole('button', { name: /close/i })).toBeNull()
    // The Details toggle lives in the Workspaces main chat bar, beside the tabs; the left sidebar
    // folds through its rail destination, never a second button beside it.
    const mainHeader = container.querySelector('[data-tree-group="grp-workspaces-main"] > [data-panel-header]')
    expect(mainHeader?.querySelector('[data-slot="workspaces-panel-toggle"]')).toBeNull()
    expect(mainHeader?.querySelector('[data-slot="workspaces-inspector-toggle"]')).not.toBeNull()
  })

  it('keeps page-surface styling off the embedded chat host', async () => {
    const { container } = renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Launch research' }))
    const chat = await screen.findByTestId('primary-chat-surface')

    expect(chat.closest('[data-page-surface]')).toBeNull()
    expect(chat.closest('[data-overlay-surface]')).toBeNull()
    expect(container.ownerDocument.querySelector('.page-sidebar-panel')?.closest('[data-page-surface]')).not.toBeNull()
    expect(container.querySelector('.workspaces-inspector')?.closest('[data-page-surface]')).not.toBeNull()
  })

  it('loads and lists workspaces from every device without an owner gate', async () => {
    renderPage()
    // Every device's shared workspaces DB is queried once (one profile per connection).
    await waitFor(() => {
      const lists = fake.calls.filter(call => call.method === 'workspaces.list')
      expect(lists.map(call => call.connection).sort()).toEqual(['conn_homelab', 'local'])
    })

    await openSwitcher()
    const localItem = await screen.findByRole('menuitemradio', { name: 'Launch' })
    const remoteItem = await screen.findByRole('menuitemradio', { name: 'Remote Lab' })
    expect(localItem.getAttribute('aria-checked')).toBe('true')
    expect(remoteItem).toBeTruthy()
    expect(screen.queryByRole('combobox', { name: /Maia|owner/i })).toBeNull()

    const menu = screen.getByRole('menu')
    expect(within(menu).getAllByText('This device').length).toBeGreaterThan(0)
    expect(within(menu).getAllByText('Homelab').length).toBeGreaterThan(0)
  })

  it('shows the selected workspace chats (grouped by agent, ghosts included) and rooms in the sidebar', async () => {
    renderPage()
    await screen.findByRole('button', { name: /^Workspaces: Launch/ })
    expect(await screen.findByText('Launch research')).toBeTruthy()
    // Chat rows carry Chats' quiet second line (the first user message when it differs from title).
    expect(screen.getByText('Research launch plan')).toBeTruthy()
    expect(screen.getAllByText('Maia').length).toBeGreaterThan(0)
    expect(screen.getByText('root-ghost')).toBeTruthy()
    expect(screen.getByText('Local Room')).toBeTruthy()
    // Remove lives in the row context menu, never as an inline button.
    expect(screen.queryAllByRole('button', { name: 'Remove' })).toHaveLength(0)
    // Right inspector carries goal + details only, never the member rows.
    expect(await screen.findByText(/Ship Friday/)).toBeTruthy()
    expect(screen.getByText('Device')).toBeTruthy()
    expect(screen.getByText('Created')).toBeTruthy()
  })

  it('opens the Chats session context menu on a member chat and moves Remove into it', async () => {
    const { container } = renderPage({
      onArchiveSession: vi.fn(),
      onBranchSession: vi.fn(),
      onDeleteSession: vi.fn(),
      onRetrySessions: vi.fn()
    })
    const row = await screen.findByRole('button', { name: 'Launch research' })
    expect(row.closest('.portal-session-item')?.querySelector('button[aria-label="Remove"]')).toBeNull()

    fireEvent.contextMenu(row.closest('.portal-session-item') as HTMLElement)

    expect(await screen.findByRole('menuitem', { name: 'Rename…' })).toBeTruthy()
    expect(screen.getByRole('menuitem', { name: 'Pin' })).toBeTruthy()
    expect(screen.getByRole('menuitem', { name: 'Branch' })).toBeTruthy()
    expect(screen.getByRole('menuitem', { name: 'Archive' })).toBeTruthy()
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toBeTruthy()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }))

    await waitFor(() =>
      expect(
        fake.calls.some(
          call => call.method === 'workspaces.remove_member' && call.params.resource_id === 'root-1'
        )
      ).toBe(true)
    )
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Launch research' })).toBeNull())
    expect(container.querySelector('[data-tree-tab="workspace-chat:ses-1"]')).toBeNull()
  })

  it('keeps Remove in the context menu for ghost chats, drafts and rooms', async () => {
    renderPage()
    const ghost = (await screen.findByText('root-ghost')).closest('.portal-session-item') as HTMLElement
    expect(ghost.querySelector('button[aria-label="Remove"]')).toBeNull()
    fireEvent.contextMenu(ghost)
    expect(await screen.findByRole('menuitem', { name: 'Remove' })).toBeTruthy()
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })

    const room = (await screen.findByRole('button', { name: 'Local Room' })).closest(
      '.portal-session-item'
    ) as HTMLElement
    expect(room.querySelector('button[aria-label="Remove"]')).toBeNull()
    fireEvent.contextMenu(room)
    expect(await screen.findByRole('menuitem', { name: 'Remove' })).toBeTruthy()
  })

  it('switches workspaces from the switcher radio list', async () => {
    renderPage()
    await openSwitcher()
    fireEvent.click(await screen.findByRole('menuitemradio', { name: 'Remote Lab' }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Workspaces: Remote Lab' })).toBeTruthy()
    })
    expect(await screen.findByText(/Ship from Homelab/)).toBeTruthy()
    expect($portalWorkspaceSelected.get()).toContain('w_remote')
  })

  it('opens a workspace chat in the center chat surface without navigating away', async () => {
    const { actions } = renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Launch research' }))
    await waitFor(() => {
      expect(actions.openWorkspaceChat).toHaveBeenCalledWith(
        'ses-1',
        expect.objectContaining({ id: 'ses-1', _lineage_root_id: 'root-1' })
      )
    })
    expect(await screen.findByTestId('workspace-chat')).toBeTruthy()
  })

  it('opens a room member in the center room view', async () => {
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Local Room' }))
    const room = await screen.findByTestId('workspace-room')
    expect(room.getAttribute('data-group')).toBe('canonical:local:default:room-1')
    expect(fake.bindGatewayGroupRoom).toHaveBeenCalled()
  })

  it('serves the cached Workspaces list across remounts without refetching', async () => {
    const first = renderPage()
    await screen.findByRole('button', { name: /^Workspaces: Launch/ })
    const firstLists = fake.calls.filter(call => call.method === 'workspaces.list').length
    const firstSessionFetches = listAllProfileSessions.mock.calls.length
    expect(firstLists).toBe(2)
    expect(firstSessionFetches).toBe(1)
    first.unmount()

    fake.calls.length = 0
    listAllProfileSessions.mockClear()

    renderPage()
    expect(await screen.findByRole('button', { name: /^Workspaces: Launch/ })).toBeTruthy()
    expect(await screen.findByText('Launch research')).toBeTruthy()
    expect(fake.calls.filter(call => call.method === 'workspaces.list')).toHaveLength(0)
    expect(listAllProfileSessions).not.toHaveBeenCalled()
  })

  it('refreshes the cached Workspaces list in the background after projects.changed', async () => {
    renderPage()
    await screen.findByRole('button', { name: /^Workspaces: Launch/ })
    const listsBefore = fake.calls.filter(call => call.method === 'workspaces.list').length

    fake.setLocal([
      {
        id: 'w_launch',
        slug: 'launch',
        name: 'Launch Updated',
        goal: 'Ship Saturday',
        archived: false,
        created_at: 1,
        members: []
      }
    ])
    act(() => $projectsChangeTick.set($projectsChangeTick.get() + 1))

    expect(await screen.findByRole('button', { name: /^Workspaces: Launch Updated/ }, { timeout: 2500 })).toBeTruthy()
    expect(fake.calls.filter(call => call.method === 'workspaces.list').length).toBeGreaterThan(listsBefore)
    expect(screen.queryByText(/Ship Friday/)).toBeNull()
  })

  it('refreshes the dedicated session page in the background after sessions.changed', async () => {
    renderPage()
    await screen.findByRole('button', { name: /^Workspaces: Launch/ })
    listAllProfileSessions.mockClear()
    listAllProfileSessions.mockResolvedValue({
      sessions: [
        {
          id: 'ses-new',
          profile: 'default',
          connection_id: 'local',
          title: 'Fresh chat',
          preview: '',
          source: 'desktop',
          started_at: 9,
          message_count: 1
        }
      ]
    })
    act(() => $sessionsChangeTick.set($sessionsChangeTick.get() + 1))

    await waitFor(() => expect(listAllProfileSessions).toHaveBeenCalledTimes(1), { timeout: 2500 })
    fireEvent.click(screen.getByRole('button', { name: 'Add existing chat' }))
    expect(within(await screen.findByRole('dialog')).getByRole('option', { name: 'Fresh chat' })).toBeTruthy()
  })

  it('refetches on remount when the cached list was invalidated while unmounted', async () => {
    const first = renderPage()
    await screen.findByRole('button', { name: /^Workspaces: Launch/ })
    first.unmount()

    fake.calls.length = 0
    act(() => $projectsChangeTick.set($projectsChangeTick.get() + 1))
    renderPage()
    await waitFor(() => expect(fake.calls.filter(call => call.method === 'workspaces.list')).toHaveLength(2))
    expect(await screen.findByRole('button', { name: /^Workspaces: Launch/ })).toBeTruthy()
  })

  it('remembers the last opened chat across Workspaces remounts', async () => {
    const first = renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Launch research' }))
    await waitFor(() => expect(first.actions.openWorkspaceChat).toHaveBeenCalledTimes(1))
    first.unmount()

    const second = renderPage()
    await waitFor(() =>
      expect(second.actions.openWorkspaceChat).toHaveBeenCalledWith(
        'ses-1',
        expect.objectContaining({ id: 'ses-1', _lineage_root_id: 'root-1' })
      )
    )
    expect(await screen.findByTestId('workspace-chat')).toBeTruthy()
  })

  it('remembers the last opened room across Workspaces remounts', async () => {
    const first = renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Local Room' }))
    await screen.findByTestId('workspace-room')
    first.unmount()

    renderPage()
    const restored = await screen.findByTestId('workspace-room')
    expect(restored.getAttribute('data-group')).toBe('canonical:local:default:room-1')
  })

  it('opens an Add existing chat dialog that filters chats by Agent first, then Chat', async () => {
    listAllProfileSessions.mockResolvedValue({
      sessions: [
        {
          id: 'ses-2',
          _lineage_root_id: 'root-2',
          profile: 'default',
          connection_id: 'local',
          title: 'Second chat',
          preview: '',
          source: 'desktop',
          started_at: 2,
          message_count: 1
        },
        {
          id: 'ses-research',
          _lineage_root_id: 'root-research',
          profile: 'researcher',
          connection_id: 'local',
          title: 'Local research notes',
          preview: '',
          source: 'telegram',
          started_at: 3,
          message_count: 2
        },
        {
          id: 'ses-remote',
          _lineage_root_id: 'root-remote',
          profile: 'researcher',
          connection_id: 'conn_homelab',
          title: 'Remote research notes',
          preview: '',
          source: 'desktop',
          started_at: 4,
          message_count: 2
        }
      ]
    } as never)

    renderPage()
    await screen.findByText('Launch research')
    expect(listAllProfileSessions).toHaveBeenCalledWith(500, 0, 'exclude', 'recent', 'all', {
      excludeSources: ['acp', 'cron', 'kanban', 'oneshot', 'subagent', 'tool']
    })

    fireEvent.click(screen.getByRole('button', { name: 'Add existing chat' }))
    const dialog = await screen.findByRole('dialog')
    const agentSelect = within(dialog).getByRole('combobox', { name: 'Agent' })
    const chatSelect = within(dialog).getByRole('combobox', { name: 'Chat' })

    await waitFor(() =>
      expect(selectOptionNames(agentSelect)).toEqual(
        expect.arrayContaining(['Maia · This device', 'researcher', 'Researcher · Homelab'])
      )
    )
    expect(selectOptionNames(chatSelect)).toEqual(['Second chat'])

    chooseOption(agentSelect, 'researcher')
    expect(selectOptionNames(chatSelect)).toEqual(['Local research notes'])

    chooseOption(agentSelect, 'Researcher · Homelab')
    expect(selectOptionNames(chatSelect)).toEqual(['Remote research notes'])

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(fake.calls.some(call => call.method === 'workspaces.add_member')).toBe(false)
  })

  it('opens an unsent draft for the chosen agent without creating a server session or membership', async () => {
    renderPage()
    await screen.findByRole('button', { name: 'Launch research' })

    fireEvent.pointerDown(await screen.findByRole('button', { name: 'New chat' }), {
      button: 0,
      pointerType: 'mouse'
    })
    fireEvent.click(await screen.findByRole('menuitem', { name: /Maia · This device/ }))

    await waitFor(() => expect($workspaceDrafts.get()).toHaveLength(1))
    const draft = $workspaceDrafts.get()[0]!
    expect(draft).toMatchObject({
      status: 'draft',
      owner: { connectionId: 'local', profile: 'default' },
      memberConnectionId: 'inst-local',
      memberProfile: 'default'
    })
    expect(
      fake.calls.some(
        call =>
          call.method === 'workspaces.add_member' ||
          (call.method === 'workspaces.set_member_goal' && call.params.session_id === draft.id)
      )
    ).toBe(false)
    expect(await screen.findByRole('button', { name: 'Untitled session' })).toBeTruthy()
    expect(screen.queryByText(draft.id)).toBeNull()
    expect($sessionTiles.get().find(tile => tile.storedSessionId === draft.id)).toMatchObject({
      openSurfaces: ['workspaces'],
      ownerRoute: { connectionId: 'local', profile: 'default' }
    })

    // A second New chat for the same agent reuses the untouched draft instead of minting another.
    fireEvent.pointerDown(await screen.findByRole('button', { name: 'New chat' }), {
      button: 0,
      pointerType: 'mouse'
    })
    fireEvent.click(await screen.findByRole('menuitem', { name: /Maia · This device/ }))
    expect($workspaceDrafts.get()).toHaveLength(1)
  })

  it('resolves an existing unsent empty chat member from the workspaces session page', async () => {
    fake.setLocal([
      {
        id: 'w_empty',
        slug: 'empty',
        name: 'Empty workspace',
        goal: '',
        archived: false,
        created_at: 1,
        members: [
          {
            kind: 'chat',
            connection_id: 'inst-local',
            profile: 'default',
            resource_id: 'local-empty',
            added_at: 1
          }
        ]
      }
    ])
    listAllProfileSessions.mockResolvedValue({
      sessions: [
        {
          id: 'local-empty',
          profile: 'default',
          connection_id: 'local',
          title: '',
          preview: '',
          source: 'gui',
          started_at: 5,
          message_count: 0
        }
      ]
    })

    renderPage()
    expect(await screen.findByRole('button', { name: 'Untitled session' })).toBeTruthy()
    expect(screen.queryByText('local-empty')).toBeNull()
  })

  it('resolves a chat member stored on an older local-reset lineage id', async () => {
    fake.setLocal([
      {
        id: 'w_lineage',
        slug: 'lineage',
        name: 'Lineage workspace',
        goal: '',
        archived: false,
        created_at: 1,
        members: [
          {
            kind: 'chat',
            connection_id: 'inst-local',
            profile: 'default',
            resource_id: 'local-lineage-owner',
            added_at: 1
          }
        ]
      }
    ])
    listAllProfileSessions.mockResolvedValue({
      sessions: [
        {
          id: 'local-lineage-tip',
          _lineage_ids: ['local-lineage-owner', 'local-lineage-tip'],
          profile: 'default',
          connection_id: 'local',
          title: '',
          preview: '',
          source: 'gui',
          started_at: 5,
          message_count: 0
        }
      ]
    })

    renderPage()
    expect(await screen.findByRole('button', { name: 'Untitled session' })).toBeTruthy()
    expect(screen.queryByText('local-lineage-owner')).toBeNull()
  })

  it('promotes a filed draft to the real workspace member after the list refresh', async () => {
    const { actions } = renderPage()
    await screen.findByRole('button', { name: 'Launch research' })

    fireEvent.pointerDown(await screen.findByRole('button', { name: 'New chat' }), {
      button: 0,
      pointerType: 'mouse'
    })
    fireEvent.click(await screen.findByRole('menuitem', { name: /Maia · This device/ }))
    await waitFor(() => expect($workspaceDrafts.get()).toHaveLength(1))
    const draft = $workspaceDrafts.get()[0]!
    const row = {
      id: 'stored-draft-1',
      profile: 'default',
      connection_id: 'local',
      title: 'First message',
      preview: 'First message',
      source: 'tui',
      started_at: 7,
      message_count: 1
    } as SessionInfo
    const member = {
      kind: 'chat' as const,
      connection_id: 'inst-local',
      profile: 'default',
      resource_id: 'stored-draft-1',
      added_at: 2
    }

    listAllProfileSessions.mockResolvedValue({ sessions: [row] })
    fake.setLocal([
      {
        id: 'w_launch',
        slug: 'launch',
        name: 'Launch',
        goal: 'Ship Friday',
        archived: false,
        created_at: 1,
        members: [member]
      }
    ])
    act(() => completeWorkspaceDraft(draft.id, { member, row, storedSessionId: 'stored-draft-1' }))

    await waitFor(() => expect($workspaceDrafts.get()).toHaveLength(0))
    expect(await screen.findByRole('button', { name: 'First message' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Untitled session' })).toBeNull()
    expect($sessionTiles.get().some(tile => tile.storedSessionId === 'stored-draft-1')).toBe(true)
    await waitFor(() =>
      expect(actions.openWorkspaceChat).toHaveBeenCalledWith(
        'stored-draft-1',
        expect.objectContaining({ id: 'stored-draft-1' })
      )
    )
  })

  it('opens a draft for an agent chosen from the reused Chats picker on that agent owner', async () => {
    renderPage()
    await screen.findByRole('button', { name: 'Launch research' })

    fireEvent.pointerDown(await screen.findByRole('button', { name: 'New chat' }), {
      button: 0,
      pointerType: 'mouse'
    })
    expect(screen.queryByRole('menuitemradio', { name: 'All agents' })).toBeNull()
    expect(screen.queryByRole('menuitem', { name: /Start blank chat/ })).toBeNull()
    fireEvent.click(await screen.findByRole('menuitem', { name: /Researcher · Homelab/ }))

    await waitFor(() => expect($workspaceDrafts.get()).toHaveLength(1))
    const draft = $workspaceDrafts.get()[0]!
    expect(draft).toMatchObject({
      status: 'draft',
      owner: { connectionId: 'conn_homelab', profile: 'researcher' },
      memberConnectionId: 'inst-homelab',
      memberProfile: 'researcher'
    })
    expect(
      fake.calls.some(
        call =>
          call.method === 'workspaces.add_member' ||
          (call.method === 'workspaces.set_member_goal' && call.params.session_id === draft.id)
      )
    ).toBe(false)
    expect(await screen.findByRole('button', { name: 'Untitled session' })).toBeTruthy()
    expect($sessionTiles.get().find(tile => tile.storedSessionId === draft.id)?.ownerRoute).toMatchObject({
      connectionId: 'conn_homelab',
      profile: 'researcher'
    })
  })

  it('creates a new group chat from Workspaces and files the created room into the workspace', async () => {
    renderPage()
    await screen.findByRole('button', { name: 'Launch research' })

    fireEvent.click(await screen.findByRole('button', { name: 'New group chat' }))
    expect(await screen.findByTestId('create-group-dialog')).toBeTruthy()
    act(() =>
      groupDialog.props?.onCreated?.('canonical:local:default:new-room', 'key', {
        binding: { connectionId: 'local', profile: 'default', roomId: 'new-room', roomName: 'New Room' },
        room: { room_id: 'new-room', name: 'New Room', members: [] }
      })
    )

    await waitFor(() =>
      expect(
        fake.calls.some(call => call.method === 'workspaces.add_member' && call.params.resource_id === 'new-room')
      ).toBe(true)
    )
    const add = fake.calls.find(call => call.method === 'workspaces.add_member')!
    expect(add.params).toMatchObject({
      kind: 'room',
      connection_id: 'inst-local',
      member_profile: 'default',
      resource_id: 'new-room'
    })
    const room = await screen.findByTestId('workspace-room')
    expect(room.getAttribute('data-group')).toBe('canonical:local:default:new-room')
  })

  it('adding a chat sets owner goal state before filing membership with member_profile', async () => {
    renderPage()
    await screen.findByText('Launch research')
    fireEvent.click(screen.getByRole('button', { name: 'Add existing chat' }))
    const dialog = await screen.findByRole('dialog')
    const chatSelect = within(dialog).getByRole('combobox', { name: 'Chat' })
    chooseOption(chatSelect, 'Second chat')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(fake.calls.some(call => call.method === 'workspaces.add_member')).toBe(true))
    expect(screen.queryByRole('dialog')).toBeNull()
    const methods = fake.calls.map(call => call.method)
    expect(methods.indexOf('workspaces.set_member_goal')).toBeLessThan(methods.indexOf('workspaces.add_member'))
    const add = fake.calls.find(call => call.method === 'workspaces.add_member')!
    expect(add.params).toMatchObject({
      kind: 'chat',
      member_profile: 'default',
      resource_id: 'root-2',
      connection_id: 'inst-local'
    })
    expect(add.connection).toBe('local')
  })

  it('adding a remote room opens the Agent/Room dialog and takes over authority before filing', async () => {
    renderPage()
    await screen.findByText('Launch research')
    fireEvent.click(screen.getByRole('button', { name: 'Add existing room' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('combobox', { name: 'Agent' })).toBeTruthy()
    const roomSelect = within(dialog).getByRole('combobox', { name: 'Room' })
    expect(selectOptionNames(roomSelect)).toEqual(['Remote Room'])
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(fake.calls.some(call => call.method === 'workspaces.add_member')).toBe(true))
    const canonical = fake.calls.filter(call => call.via === 'canonical').map(call => call.method)
    expect(canonical).toEqual([
      'groups.state',
      'groups.stop',
      'groups.log',
      'groups.replicate',
      'groups.promote',
      'groups.demote'
    ])
    const add = fake.calls.find(call => call.method === 'workspaces.add_member')!
    expect(add.params).toMatchObject({ kind: 'room', connection_id: 'inst-local', resource_id: 'room-remote' })
    expect(add.connection).toBe('local')
  })

  it('opens the New workspace form from the switcher even while a chat tab is active', async () => {
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Launch research' }))
    await screen.findByTestId('workspace-chat')

    await openSwitcher()
    fireEvent.click(await screen.findByRole('menuitem', { name: 'New workspace' }))

    expect(await screen.findByPlaceholderText('Launch prep')).toBeTruthy()
  })

  it('creates a workspace on the active/current device from the switcher menu', async () => {
    const { container } = renderPage()
    await screen.findByRole('button', { name: /^Workspaces: Launch/ })
    expect(container.ownerDocument.querySelector('.page-sidebar-panel .new-agent-row')).toBeNull()
    await openSwitcher()
    fireEvent.click(await screen.findByRole('menuitem', { name: 'New workspace' }))
    fireEvent.change(screen.getByPlaceholderText('Launch prep'), { target: { value: 'Trip' } })
    fireEvent.change(screen.getByPlaceholderText(/working toward|pour|Ziel|objetivo|目指|努力|努力|целью|الهدف/), {
      target: { value: 'Book flights' }
    })
    fireEvent.click(screen.getAllByRole('button', { name: /^hsl\(/ })[0])
    fireEvent.click(screen.getByRole('button', { name: 'rocket' }))
    fireEvent.click(screen.getByRole('button', { name: 'Create workspace' }))
    await waitFor(() => expect(fake.calls.some(call => call.method === 'workspaces.create')).toBe(true))
    const create = fake.calls.find(call => call.method === 'workspaces.create')!
    expect(create.connection).toBe('local')
    expect(create.profile).toBe('default')
    expect(create.params).toMatchObject({ icon: 'rocket' })
    expect(create.params.color).toMatch(/^hsl\(/)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Workspaces: Trip' })).toBeTruthy()
    })
  })

  it('creates a workspace on another device picked in the create form', async () => {
    renderPage()
    await screen.findByRole('button', { name: /^Workspaces: Launch/ })
    await openSwitcher()
    fireEvent.click(await screen.findByRole('menuitem', { name: 'New workspace' }))
    fireEvent.change(screen.getByPlaceholderText('Launch prep'), { target: { value: 'Remote Trip' } })
    const device = screen.getByRole('combobox', { name: 'Device' })
    expect(selectOptionNames(device)).toEqual(expect.arrayContaining(['This device', 'Homelab']))
    chooseOption(device, 'Homelab')
    fireEvent.click(screen.getByRole('button', { name: 'Create workspace' }))
    await waitFor(() => expect(fake.calls.some(call => call.method === 'workspaces.create')).toBe(true))
    const create = fake.calls.find(call => call.method === 'workspaces.create')!
    expect(create.connection).toBe('conn_homelab')
    expect(create.profile).toBe('researcher')
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Workspaces: Remote Trip' })).toBeTruthy()
    })
  })

  it('changes the selected workspace appearance from the switcher kebab menu', async () => {
    renderPage()
    await screen.findByRole('button', { name: 'Workspaces: Launch' })
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Actions' }), { button: 0, pointerType: 'mouse' })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Appearance' }))
    fireEvent.click(await screen.findByRole('button', { name: 'rocket' }))

    await waitFor(() => expect(fake.calls.some(call => call.method === 'workspaces.update')).toBe(true))
    expect(fake.calls.find(call => call.method === 'workspaces.update')?.params).toMatchObject({
      id: 'w_launch',
      icon: 'rocket'
    })
  })

  it('saves a workspace goal and rewrites the member goal snapshots on the owner gateways', async () => {
    renderPage()
    await screen.findByText('Launch research')
    const goalButtons = screen.getAllByRole('button', { name: 'Goal' })
    fireEvent.click(goalButtons[goalButtons.length - 1])
    const textarea = await screen.findByPlaceholderText(/working toward|pour|Ziel|objetivo|目指|努力|努力|целью|الهدف/)
    fireEvent.change(textarea, { target: { value: 'Ship Thursday' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(fake.calls.some(call => call.method === 'workspaces.update')).toBe(true))
    const update = fake.calls.find(call => call.method === 'workspaces.update')!
    expect(update.params).toMatchObject({ id: 'w_launch', goal: 'Ship Thursday' })
    await waitFor(() => expect(fake.calls.some(call => call.method === 'workspaces.set_member_goal')).toBe(true))
    expect(await screen.findByText('Ship Thursday')).toBeTruthy()
  })

  it('folds the sidebar through the global panel toggle without a chat-bar button', async () => {
    const { container } = renderPage()
    await screen.findByRole('button', { name: /^Workspaces: Launch/ })
    expect(container.ownerDocument.querySelector('.page-sidebar-panel')).not.toBeNull()
    expect(container.querySelector('[data-slot="workspaces-panel-toggle"]')).toBeNull()
    expect(screen.queryByRole('button', { name: en.simplifiedAgents.showPanel })).toBeNull()
    expect(screen.queryByRole('button', { name: en.simplifiedAgents.hidePanel })).toBeNull()

    act(() => togglePageSidebar())
    await waitFor(() => expect(container.ownerDocument.querySelector('.page-sidebar-panel')).toBeNull())

    act(() => togglePageSidebar())
    await waitFor(() => expect(container.ownerDocument.querySelector('.page-sidebar-panel')).not.toBeNull())
  })

  it('opens the page sidebar sheet from the compact navigation menu button', async () => {
    $widthClass.set('compact')
    const { container } = renderPage()
    await screen.findByText('Pick a chat or room on the left to open it here.')
    expect(container.ownerDocument.querySelector('.page-sidebar-panel')).toBeNull()

    const menu = compactNavButton(container)
    expect(menu.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(menu)
    expect($shellSheet.get()).toBe('page')
    expect(await screen.findByRole('button', { name: 'Launch research' })).toBeTruthy()
    expect(compactNavButton(container).getAttribute('aria-expanded')).toBe('true')

    fireEvent.click(compactNavButton(container))
    expect($shellSheet.get()).toBeNull()
    expect(container.ownerDocument.querySelector('.page-sidebar-panel')).toBeNull()
  })

  it('toggles the sidebar sheet from the global panel toggle at medium widths', async () => {
    $widthClass.set('medium')
    const { container } = renderPage()
    await screen.findByText('Pick a chat or room on the left to open it here.')
    expect(container.ownerDocument.querySelector('.page-sidebar-panel')).toBeNull()

    act(() => togglePageSidebar())
    expect($shellSheet.get()).toBe('page')
    expect(await screen.findByRole('button', { name: 'Launch research' })).toBeTruthy()
    const panel = container.ownerDocument.querySelector('.page-sidebar-panel')
    expect(panel).not.toBeNull()
    expect(panel?.closest('[data-page-surface]')).not.toBeNull()
    expect(panel?.parentElement?.parentElement).toBe(container.ownerDocument.body)

    act(() => togglePageSidebar())
    expect($shellSheet.get()).toBeNull()
    expect(container.ownerDocument.querySelector('.page-sidebar-panel')).toBeNull()
  })

  it('closes the compact sidebar sheet when New workspace opens the form', async () => {
    $widthClass.set('compact')
    const { container } = renderPage()
    await screen.findByText('Pick a chat or room on the left to open it here.')
    fireEvent.click(compactNavButton(container))
    expect($shellSheet.get()).toBe('page')

    await openSwitcher()
    fireEvent.click(await screen.findByRole('menuitem', { name: 'New workspace' }))
    expect($shellSheet.get()).toBeNull()
    expect(container.ownerDocument.querySelector('.page-sidebar-panel')).toBeNull()
    expect(screen.getByPlaceholderText('Launch prep')).toBeTruthy()
  })

  it('closes the compact sidebar sheet after switching workspace or opening a chat', async () => {
    $widthClass.set('compact')
    const { container } = renderPage()
    await screen.findByText('Pick a chat or room on the left to open it here.')
    fireEvent.click(compactNavButton(container))
    expect($shellSheet.get()).toBe('page')

    await openSwitcher()
    fireEvent.click(await screen.findByRole('menuitemradio', { name: 'Remote Lab' }))
    await waitFor(() => expect($shellSheet.get()).toBeNull())
    expect(container.ownerDocument.querySelector('.page-sidebar-panel')).toBeNull()
    expect(screen.getAllByText('Remote Lab').length).toBeGreaterThan(0)

    fireEvent.click(compactNavButton(container))
    expect($shellSheet.get()).toBe('page')
    await openSwitcher()
    fireEvent.click(await screen.findByRole('menuitemradio', { name: 'Launch' }))
    await waitFor(() => expect($shellSheet.get()).toBeNull())

    fireEvent.click(compactNavButton(container))
    expect($shellSheet.get()).toBe('page')
    fireEvent.click(await screen.findByRole('button', { name: 'Launch research' }))
    expect($shellSheet.get()).toBeNull()
    expect(container.ownerDocument.querySelector('.page-sidebar-panel')).toBeNull()
  })

  it('shows the Workspaces sidebar beside the compact rail nav sheet', async () => {
    $widthClass.set('compact')
    $shellSheet.set('nav')
    const { container } = renderPage()
    expect(await screen.findByRole('button', { name: 'Launch research' })).toBeTruthy()
    const panel = container.ownerDocument.querySelector('.page-sidebar-panel')
    expect(panel).not.toBeNull()
    expect(panel?.parentElement?.parentElement).toBe(container.ownerDocument.body)
  })

  it('renders the Chats-like tree panes around member chat tabs without a fake workspace tab', async () => {
    const { container } = renderPage()
    await screen.findByRole('button', { name: /^Workspaces: Launch/ })
    await screen.findByText(/Ship Friday/)

    const sidebar = container.querySelector('.workspaces-sidebar-host .page-sidebar-panel')
    expect(sidebar).not.toBeNull()
    expect(sidebar?.closest('[data-tree-group="grp-workspaces-sessions"]')).not.toBeNull()
    expect(container.querySelector('.workspaces-main-pane')).not.toBeNull()
    const inspector = container.querySelector('.workspaces-inspector-host .workspaces-inspector')
    expect(inspector).not.toBeNull()
    expect(inspector?.closest('[data-tree-group="grp-workspaces-inspector"]')).not.toBeNull()
    // With no chat open the main workspace screen shows directly, with no workspace tab.
    expect(await screen.findByText('Pick a chat or room on the left to open it here.')).toBeTruthy()
    expect(container.querySelector('[data-tree-tab="workspace"]')).toBeNull()
    expect(tabIds(container)).toEqual([])

    const globalSelectionBefore = $selectedStoredSessionId.get()
    fireEvent.click(await screen.findByRole('button', { name: 'Launch research' }))
    await screen.findByTestId('workspace-chat')

    expect(container.querySelector('[data-tree-tab="workspace"]')).toBeNull()
    expect(tabIds(container)).toEqual(['workspace-chat:ses-1'])
    expect(container.querySelector('[data-tree-tab="workspace-chat:ses-1"]')?.getAttribute('aria-selected')).toBe('true')

    const chat = await screen.findByTestId('workspace-chat')
    expect(chat.closest('[data-tree-group="grp-workspaces-main"]')).not.toBeNull()
    const surface = within(chat).getByTestId('primary-chat-surface')
    expect(surface.getAttribute('data-wired')).toBe('')
    expect(surface.getAttribute('data-view-stored')).toBe('ses-1')
    expect($selectedStoredSessionId.get()).toBe(globalSelectionBefore)

    const inspectorToggle = container.querySelector<HTMLElement>('[data-slot="workspaces-inspector-toggle"]')
    expect(inspectorToggle).not.toBeNull()
    fireEvent.click(inspectorToggle!)
    await waitFor(() => expect(container.querySelector('.workspaces-inspector-host')).toBeNull())
    fireEvent.click(inspectorToggle!)
    await waitFor(() => expect(container.querySelector('.workspaces-inspector-host')).not.toBeNull())
  })

  it('opens the Details inspector as a narrow overlay sheet and closes it on a tap outside', async () => {
    $widthClass.set('compact')
    const { container } = renderPage()
    await screen.findByText('Pick a chat or room on the left to open it here.')

    fireEvent.click(compactNavButton(container))
    await screen.findByRole('button', { name: 'Launch research' })
    fireEvent.click(await screen.findByRole('button', { name: 'Launch research' }))
    await screen.findByTestId('workspace-chat')

    const toggle = container.querySelector<HTMLElement>('[data-slot="workspaces-inspector-toggle"]')!
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(container.querySelector('[data-tree-group="grp-workspaces-inspector"]')).toBeNull()

    fireEvent.click(toggle)
    const overlay = await waitFor(() => {
      const node = globalThis.document.querySelector<HTMLElement>('[data-narrow-overlay="workspace-inspector"]')
      expect(node).not.toBeNull()

      return node!
    })
    expect(overlay.querySelector('.workspaces-inspector')).not.toBeNull()
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    // The inspector is an overlay sheet: the chat's own tree keeps no docked inspector zone.
    expect(container.querySelector('[data-tree-group="grp-workspaces-inspector"]')).toBeNull()

    const backdrop = globalThis.document.querySelector<HTMLElement>('[data-narrow-overlay-backdrop]')!
    expect(backdrop).not.toBeNull()
    fireEvent.pointerDown(backdrop, { button: 0, clientX: 10, clientY: 10, pointerId: 1 })
    fireEvent.pointerUp(backdrop, { button: 0, clientX: 10, clientY: 10, pointerId: 1 })
    await waitFor(() =>
      expect(globalThis.document.querySelector('[data-narrow-overlay="workspace-inspector"]')).toBeNull()
    )
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
  })

  it('closes the last chat tab back to the workspace screen and does not restore it on remount', async () => {
    const first = renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Launch research' }))
    await screen.findByTestId('workspace-chat')
    expect(tabIds(first.container)).toEqual(['workspace-chat:ses-1'])

    closePaneTab(first.container, 'workspace-chat:ses-1')

    await waitFor(() => expect(first.container.querySelector('[data-tree-tab="workspace-chat:ses-1"]')).toBeNull())
    await waitFor(() => expect(screen.queryByTestId('workspace-chat')).toBeNull())
    expect(tabIds(first.container)).toEqual([])
    expect(await screen.findByText('Pick a chat or room on the left to open it here.')).toBeTruthy()
    expect($sessionTiles.get().some(tile => tile.storedSessionId === 'ses-1')).toBe(false)

    first.unmount()
    const second = renderPage()
    await screen.findByRole('button', { name: /^Workspaces: Launch/ })
    expect(await screen.findByText('Pick a chat or room on the left to open it here.')).toBeTruthy()
    expect(second.container.querySelector('[data-tree-tab="workspace-chat:ses-1"]')).toBeNull()
    expect(screen.queryByTestId('workspace-chat')).toBeNull()
  })

  it('closes the active member tab while another tab remains', async () => {
    const { container } = renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Launch research' }))
    await screen.findByTestId('workspace-chat')
    fireEvent.click(await screen.findByRole('button', { name: 'Local Room' }))
    await screen.findByTestId('workspace-room')

    const roomTabId = tabIds(container).find(id => id?.startsWith('workspace-room:'))!
    expect(container.querySelector(`[data-tree-tab="${roomTabId}"]`)?.getAttribute('aria-selected')).toBe('true')

    closePaneTab(container, roomTabId)

    await waitFor(() => expect(tabIds(container)).toEqual(['workspace-chat:ses-1']))
    expect(container.querySelector('[data-tree-tab="workspace-chat:ses-1"]')?.getAttribute('aria-selected')).toBe('true')
    expect(await screen.findByTestId('workspace-chat')).toBeTruthy()
    expect(screen.queryByTestId('workspace-room')).toBeNull()
  })

  it('closes member chat and room tabs individually, including the last remaining room tab', async () => {
    const { container } = renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Launch research' }))
    await screen.findByTestId('workspace-chat')
    fireEvent.click(await screen.findByRole('button', { name: 'Local Room' }))
    await screen.findByTestId('workspace-room')

    const roomTabId = tabIds(container).find(id => id?.startsWith('workspace-room:'))
    expect(roomTabId).toBeTruthy()
    expect(tabIds(container)).toEqual(expect.arrayContaining(['workspace-chat:ses-1', roomTabId]))

    // Closing the inactive chat tab leaves the room tab in front.
    closePaneTab(container, 'workspace-chat:ses-1')
    await waitFor(() => expect(container.querySelector('[data-tree-tab="workspace-chat:ses-1"]')).toBeNull())
    expect(tabIds(container)).toEqual([roomTabId])
    expect(await screen.findByTestId('workspace-room')).toBeTruthy()

    // Closing the last remaining tab returns to the workspace screen.
    closePaneTab(container, roomTabId!)
    await waitFor(() => expect(container.querySelector(`[data-tree-tab="${roomTabId}"]`)).toBeNull())
    expect(tabIds(container)).toEqual([])
    expect(await screen.findByText('Pick a chat or room on the left to open it here.')).toBeTruthy()
  })

  it('puts the Workspaces tab dropdown in the compact chat bar alongside the menu and switches', async () => {
    const origMatchMedia = window.matchMedia
    globalThis.document.documentElement.dataset.hermesDesktopHost = 'browser'
    window.matchMedia = (() => ({
      addEventListener: () => {},
      matches: true,
      removeEventListener: () => {}
    })) as unknown as typeof window.matchMedia
    $widthClass.set('compact')

    try {
      const { container } = renderPage()
      fireEvent.click(compactNavButton(container))
      await screen.findByRole('button', { name: /^Workspaces: Launch/ })
      fireEvent.click(await screen.findByRole('button', { name: 'Launch research' }))
      await screen.findByTestId('workspace-chat')

      const mainHeader = container.querySelector<HTMLElement>(
        '[data-tree-group="grp-workspaces-main"] > [data-panel-header]'
      )
      expect(mainHeader).not.toBeNull()
      const leading = mainHeader!.querySelector('[data-slot="portal-chat-bar-leading"]')
      const picker = mainHeader!.querySelector<HTMLElement>('[data-slot="compact-tab-picker"]')
      const tools = mainHeader!.querySelector('[data-slot="portal-chat-bar-tools"]')
      expect(leading?.querySelector('[data-slot="compact-nav-toggle"]')).not.toBeNull()
      expect(picker).not.toBeNull()
      expect(tools?.querySelector('[data-slot="workspaces-panel-toggle"]')).toBeNull()
      expect(tools?.querySelector('[data-slot="workspaces-inspector-toggle"]')).not.toBeNull()
      // One top bar: menu leading, tab dropdown filling the middle, Workspaces switches trailing.
      expect(leading!.compareDocumentPosition(picker!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(picker!.compareDocumentPosition(tools!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(container.querySelectorAll('[data-slot="compact-tab-picker"]')).toHaveLength(1)

      fireEvent.pointerDown(picker!, { button: 0, ctrlKey: false, pointerType: 'mouse' })
      const options = screen.getAllByRole('menuitemradio')
      // Only the open chat tab appears; the workspace fallback screen is not a tab.
      expect(options).toHaveLength(1)
      expect(options[0]?.textContent).toBeTruthy()
      expect(options[0]?.textContent).not.toBe('Launch')
      fireEvent.click(options[0]!)
      const active = workspacesTreeStore.$layoutTree.get()
      expect(active?.type === 'split' ? active.children[1] : active).toMatchObject({ active: 'workspace-chat:ses-1' })
    } finally {
      window.matchMedia = origMatchMedia
      delete globalThis.document.documentElement.dataset.hermesDesktopHost
    }
  })

  it('opens multiple member chats and rooms as tabs in the Workspaces pane tree, isolated from Chats', async () => {
    const { container } = renderPage()
    const activeBefore = defaultTreeStore.$layoutTree.get()

    fireEvent.click(await screen.findByRole('button', { name: 'Launch research' }))
    await screen.findByTestId('workspace-chat')
    fireEvent.click(await screen.findByRole('button', { name: 'Local Room' }))
    await screen.findByTestId('workspace-room')

    const tabs = [...container.querySelectorAll('[data-tree-tab]')].map(el => el.getAttribute('data-tree-tab'))
    expect(tabs).toContain('workspace-chat:ses-1')
    expect(tabs.some(id => id?.startsWith('workspace-room:'))).toBe(true)
    expect(allPaneIds(workspacesTreeStore.$layoutTree.get()!)).toEqual(
      expect.arrayContaining(['workspace-chat:ses-1', expect.stringMatching(/^workspace-room:/)])
    )
    expect(defaultTreeStore.$layoutTree.get()).toBe(activeBefore)
  })

  it('sizes the Details inspector like the Chats right sidebar', async () => {
    const { container } = renderPage()
    await screen.findByRole('button', { name: /^Workspaces: Launch/ })

    const inspectorPane = registry
      .getArea(workspacesTreeStore.paneArea)
      .find(entry => entry.id === 'workspace-inspector')
    expect(inspectorPane?.data).toMatchObject({
      minWidth: '17.5rem',
      placement: 'right',
      width: DEVELOPER_TOOL_PANEL_WIDTH
    })
    expect((inspectorPane?.data as { maxWidth?: string } | undefined)?.maxWidth).toBeUndefined()
    const wrapper = container.querySelector('[data-tree-group="grp-workspaces-inspector"]')?.parentElement
    expect(wrapper?.getAttribute('style')).toContain(`flex: 0 1 ${DEVELOPER_TOOL_PANEL_WIDTH}`)
    expect(wrapper?.getAttribute('style')).toContain('min-width: 17.5rem')
  })

  it('releases Workspaces-owned pane/session claims on unmount', async () => {
    const { unmount } = renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Launch research' }))
    await screen.findByTestId('workspace-chat')
    expect($sessionTiles.get().find(tile => tile.storedSessionId === 'ses-1')?.openSurfaces).toContain('workspaces')

    unmount()

    expect($sessionTiles.get().some(tile => tile.openSurfaces?.includes('workspaces'))).toBe(false)
    expect(allPaneIds(workspacesTreeStore.$layoutTree.get()!)).not.toEqual(
      expect.arrayContaining([expect.stringMatching(/^workspace-(chat|room):/)])
    )
  })
})
