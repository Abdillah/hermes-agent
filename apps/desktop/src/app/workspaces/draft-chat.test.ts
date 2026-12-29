import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { SessionInfo } from '@/types/hermes'

const mocks = vi.hoisted(() => ({
  createGatewaySession: vi.fn(),
  desktopSessionCreateParams: vi.fn(),
  markSessionCreatedThisRun: vi.fn(),
  requestGatewayForAgent: vi.fn(),
  resolveNewSessionCwd: vi.fn(() => '/work'),
  upsertOptimisticSession: vi.fn()
}))

vi.mock('@/app/session/hooks/use-session-actions/session-create-request', () => ({
  createGatewaySession: mocks.createGatewaySession,
  desktopSessionCreateParams: mocks.desktopSessionCreateParams
}))

vi.mock('@/app/session/hooks/use-session-actions/created-this-run', () => ({
  markSessionCreatedThisRun: mocks.markSessionCreatedThisRun
}))

vi.mock('@/app/session/hooks/use-session-actions/utils', () => ({
  upsertOptimisticSession: mocks.upsertOptimisticSession
}))

vi.mock('@/store/gateway', () => ({
  requestGatewayForAgent: mocks.requestGatewayForAgent
}))

vi.mock('@/store/projects', () => ({
  resolveNewSessionCwd: mocks.resolveNewSessionCwd
}))

const { $sessions, setSessions } = await import('@/store/session')
const {
  $workspaceDrafts,
  createWorkspaceDraft,
  createWorkspaceDraftSession,
  workspaceDraftMember,
  workspaceDraftOwnerRoute,
  workspaceDraftSessionRow
} = await import('./draft-chat')

function makeDraft(overrides: Partial<Parameters<typeof createWorkspaceDraft>[0]> = {}) {
  return createWorkspaceDraft({
    workspaceKey: '["local","w_1"]',
    workspaceId: 'w_1',
    workspaceName: 'Launch',
    workspaceGoal: 'Ship Friday',
    authorityConnectionId: 'local',
    authorityProfile: 'default',
    owner: { connectionId: 'local', profile: 'default' },
    memberConnectionId: 'inst-local',
    ...overrides
  })
}

function optimisticRow(id: string, preview: string): SessionInfo {
  return {
    connection_id: 'local',
    ended_at: null,
    id,
    input_tokens: 0,
    is_active: true,
    last_active: 1,
    message_count: 0,
    model: null,
    output_tokens: 0,
    preview,
    profile: 'default',
    source: 'tui',
    started_at: 1,
    title: null,
    tool_call_count: 0
  }
}

describe('workspace draft chats', () => {
  beforeEach(() => {
    $workspaceDrafts.set([])
    setSessions([])
    mocks.createGatewaySession.mockReset()
    mocks.desktopSessionCreateParams.mockReset()
    mocks.markSessionCreatedThisRun.mockReset()
    mocks.requestGatewayForAgent.mockReset()
    mocks.resolveNewSessionCwd.mockClear()
    mocks.upsertOptimisticSession.mockReset()
    mocks.desktopSessionCreateParams.mockResolvedValue({ cols: 96, source: 'desktop' })
  })

  afterEach(() => {
    $workspaceDrafts.set([])
    setSessions([])
  })

  it('derives the provisional row, member and exact owner route from the draft', () => {
    const draft = makeDraft({
      owner: { connectionId: 'conn_1', profile: 'research', targetProfile: 'default' },
      memberConnectionId: 'inst-1'
    })

    expect(workspaceDraftOwnerRoute(draft)).toEqual({
      connectionId: 'conn_1',
      profile: 'research',
      targetProfile: 'default'
    })
    expect(workspaceDraftMember(draft)).toMatchObject({
      kind: 'chat',
      connection_id: 'inst-1',
      profile: 'default',
      resource_id: draft.id
    })
    expect(workspaceDraftSessionRow(draft)).toMatchObject({
      id: draft.id,
      profile: 'default',
      connection_id: 'conn_1',
      provisional: true,
      message_count: 0
    })
  })

  it('creates the real session on submit and files the workspace goal and membership before returning', async () => {
    const draft = makeDraft()
    const row = optimisticRow('stored-1', 'hello draft')
    mocks.createGatewaySession.mockResolvedValue({
      info: { cwd: '/work', model: 'model-a' },
      session_id: 'rt-1',
      stored_session_id: 'stored-1'
    })
    mocks.upsertOptimisticSession.mockImplementation((_created, id, _title, preview) => {
      setSessions([optimisticRow(id, preview)])
    })
    mocks.requestGatewayForAgent.mockResolvedValue({})

    const requestGateway = vi.fn()
    const created = await createWorkspaceDraftSession(draft.id, 'hello draft', requestGateway as never)

    expect(created).toMatchObject({
      runtimeId: 'rt-1',
      storedSessionId: 'stored-1',
      row: { id: 'stored-1', preview: 'hello draft' },
      member: {
        kind: 'chat',
        connection_id: 'inst-local',
        profile: 'default',
        resource_id: 'stored-1'
      },
      ownerRoute: { connectionId: 'local', profile: 'default' }
    })
    expect(mocks.createGatewaySession).toHaveBeenCalledWith(
      { connectionId: 'local', profile: 'default' },
      { cols: 96, source: 'desktop', request_id: draft.requestId },
      requestGateway
    )
    expect(mocks.markSessionCreatedThisRun).toHaveBeenCalledWith('stored-1')
    expect(mocks.upsertOptimisticSession).toHaveBeenCalledWith(
      expect.objectContaining({ session_id: 'rt-1', stored_session_id: 'stored-1' }),
      'stored-1',
      null,
      'hello draft',
      null,
      undefined,
      { connectionId: 'local', profile: 'default' }
    )
    expect(
      mocks.requestGatewayForAgent.mock.calls.map(([connection, profile, method]) => [connection, profile, method])
    ).toEqual([
      ['local', 'default', 'workspaces.set_member_goal'],
      ['local', 'default', 'workspaces.add_member']
    ])
    expect(mocks.requestGatewayForAgent.mock.calls[0]?.[3]).toMatchObject({
      profile: 'default',
      session_id: 'stored-1',
      workspace_id: 'w_1',
      name: 'Launch',
      goal: 'Ship Friday'
    })
    expect(mocks.requestGatewayForAgent.mock.calls[1]?.[3]).toMatchObject({
      profile: 'default',
      id: 'w_1',
      kind: 'chat',
      connection_id: 'inst-local',
      member_profile: 'default',
      resource_id: 'stored-1'
    })
  })

  it('closes a minted runtime and files nothing when the create returns no stored id', async () => {
    const draft = makeDraft()
    mocks.createGatewaySession.mockResolvedValue({ info: {}, session_id: 'rt-orphan' })
    mocks.requestGatewayForAgent.mockResolvedValue({})

    const created = await createWorkspaceDraftSession(draft.id, 'hello', vi.fn() as never)

    expect(created).toBeNull()
    expect(mocks.requestGatewayForAgent).toHaveBeenCalledWith('local', 'default', 'session.close', {
      session_id: 'rt-orphan'
    })
    expect(mocks.requestGatewayForAgent).toHaveBeenCalledTimes(1)
    expect($sessions.get()).toEqual([])
  })

  it('closes the minted runtime and rethrows when workspace filing fails', async () => {
    const draft = makeDraft()
    mocks.createGatewaySession.mockResolvedValue({
      info: {},
      session_id: 'rt-filing-failure',
      stored_session_id: 'stored-filing-failure'
    })
    mocks.requestGatewayForAgent.mockImplementation(async (_connection, _profile, method) => {
      if (method === 'workspaces.set_member_goal') {
        throw new Error('filing failed')
      }

      return {}
    })

    await expect(createWorkspaceDraftSession(draft.id, 'hello', vi.fn() as never)).rejects.toThrow('filing failed')
    expect(mocks.requestGatewayForAgent).toHaveBeenCalledWith('local', 'default', 'session.close', {
      session_id: 'rt-filing-failure'
    })
    expect($sessions.get()).toEqual([])
  })

  it('single-flights concurrent first submits into one backend create', async () => {
    const draft = makeDraft()
    let finishCreate: (value: unknown) => void = () => undefined
    mocks.createGatewaySession.mockImplementation(
      () =>
        new Promise(resolve => {
          finishCreate = resolve
        })
    )
    mocks.requestGatewayForAgent.mockResolvedValue({})
    mocks.upsertOptimisticSession.mockImplementation((_created, id, _title, preview) => {
      setSessions([optimisticRow(id, preview)])
    })

    const requestGateway = vi.fn() as never
    const first = createWorkspaceDraftSession(draft.id, 'hello', requestGateway)
    const second = createWorkspaceDraftSession(draft.id, 'hello', requestGateway)
    await vi.waitFor(() => expect(mocks.createGatewaySession).toHaveBeenCalledTimes(1))
    finishCreate({ info: {}, session_id: 'rt-once', stored_session_id: 'stored-once' })

    const [left, right] = await Promise.all([first, second])
    expect(left).toBe(right)
    expect(left?.runtimeId).toBe('rt-once')
    expect(mocks.createGatewaySession).toHaveBeenCalledTimes(1)
  })
})
