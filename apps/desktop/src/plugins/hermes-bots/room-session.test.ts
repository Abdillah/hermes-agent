import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { CanonicalGroupBinding, CanonicalRoomMember } from './canonical-groups'

const { hostMock, requestForBotMock } = vi.hoisted(() => ({
  hostMock: { notify: vi.fn(), notifyError: vi.fn(), openSession: vi.fn() },
  requestForBotMock: vi.fn()
}))

vi.mock('@hermes/plugin-sdk', () => ({ host: hostMock }))

vi.mock('./group-room-ui', () => ({
  fill: (template: string, values: Record<string, string>) =>
    Object.entries(values).reduce((text, [key, value]) => text.replaceAll(`{${key}}`, value), template)
}))

vi.mock('./routing', () => ({
  botWorkspaceOwnerKey: (bot: { name?: string }) => `bot:${bot?.name || 'default'}`,
  requestForBot: requestForBotMock
}))

const binding: CanonicalGroupBinding = { connectionId: 'local', profile: 'default', roomId: 'room-1' }
const member = (overrides: Partial<CanonicalRoomMember> = {}): CanonicalRoomMember => ({
  member_id: 'ops-1',
  profile: 'ops',
  handle: 'ops',
  ...overrides
})
const copy = {
  memberSessionTitle: '{name} · group session (hidden)',
  memberSessionNotStarted: '{name} hasn’t started a group session yet.',
  memberSessionOpenFailed: 'Couldn’t open {name}’s group session.'
}

beforeEach(() => {
  vi.clearAllMocks()
  hostMock.openSession.mockResolvedValue(undefined)
})

async function loadModule() {
  vi.resetModules()

  return import('./room-session')
}

describe('openMemberRoomSession', () => {
  it('resolves the hidden room session by title and opens it read-only as a labelled Bots tab', async () => {
    requestForBotMock.mockResolvedValue({
      sessions: [{ id: 'root-1', resolved_id: 'tip-1', title: 'Group: room-1' }]
    })

    const { openMemberRoomSession } = await loadModule()

    await openMemberRoomSession(binding, member(), copy)

    expect(requestForBotMock).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'ops' }),
      'session.list',
      expect.objectContaining({ title: 'Group: room-1', include_hidden: true, profile: 'ops' }),
      { spawnPriority: 'foreground' }
    )
    expect(hostMock.openSession).toHaveBeenCalledWith(
      'tip-1',
      expect.objectContaining({
        intent: 'tab',
        profile: 'ops',
        readOnly: true,
        tabTitle: 'ops · group session (hidden)',
        workspaceMode: 'bots'
      })
    )
    expect(hostMock.notifyError).not.toHaveBeenCalled()
  })

  it('routes a remote-connection room on its own connection, not the ambient one', async () => {
    requestForBotMock.mockResolvedValue({ sessions: [{ session_id: 'stored-9', title: 'Group: room-1' }] })

    const { openMemberRoomSession } = await loadModule()

    await openMemberRoomSession({ ...binding, connectionId: 'ssh-box' }, member(), copy)

    expect(hostMock.openSession).toHaveBeenCalledWith(
      'stored-9',
      expect.objectContaining({
        route: { connectionId: 'ssh-box', mode: 'remote', profile: 'ops', targetProfile: 'ops' }
      })
    )
  })

  it('tells the user when the member has not started a room session yet', async () => {
    requestForBotMock.mockResolvedValue({ sessions: [] })

    const { openMemberRoomSession } = await loadModule()

    await openMemberRoomSession(binding, member(), copy)

    expect(hostMock.openSession).not.toHaveBeenCalled()
    expect(hostMock.notify).toHaveBeenCalledWith({ kind: 'info', message: 'ops hasn’t started a group session yet.' })
  })

  it('surfaces a lookup failure instead of opening anything', async () => {
    const boom = new Error('gateway down')

    requestForBotMock.mockRejectedValue(boom)

    const { openMemberRoomSession } = await loadModule()

    await openMemberRoomSession(binding, member(), copy)

    expect(hostMock.openSession).not.toHaveBeenCalled()
    expect(hostMock.notifyError).toHaveBeenCalledWith(boom, 'Couldn’t open ops’s group session.')
  })

  it('does not treat a peer-target member as local', async () => {
    const { isLocalRoomMember } = await loadModule()

    expect(isLocalRoomMember(member())).toBe(true)
    expect(isLocalRoomMember(member({ target: { kind: 'local', profile: 'ops' } }))).toBe(true)
    expect(isLocalRoomMember(member({ target: { kind: 'peer', peer_id: 'p1' } }))).toBe(false)
  })
})
