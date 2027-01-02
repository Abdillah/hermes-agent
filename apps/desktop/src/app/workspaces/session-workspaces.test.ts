import { describe, expect, it } from 'vitest'

import { makeSessionInfo } from '@/test/session-info'

import type { WorkspaceEntry } from './model'
import { buildWorkspaceSessionNameIndex, resolveWorkspaceNameForSession } from './session-workspaces'

const entry = (name: string, members: WorkspaceEntry['workspace']['members']): WorkspaceEntry => ({
  authority: {
    connectionId: 'local',
    connectionKey: 'local',
    deviceLabel: 'This device',
    installId: 'inst-local',
    ownerKey: 'inst-local',
    profile: 'default'
  },
  key: JSON.stringify(['inst-local', name]),
  workspace: {
    archived: false,
    created_at: 1,
    goal: '',
    id: name.toLowerCase(),
    members,
    name,
    slug: name.toLowerCase()
  }
})

const connections = {
  connections: [
    { id: 'local', installId: 'inst-local' },
    { id: 'homelab', installId: 'inst-homelab' }
  ]
} as never

describe('workspace names for Chats rows', () => {
  it('resolves a session row to its Workspaces workspace by install id, profile and lineage root', () => {
    const names = buildWorkspaceSessionNameIndex([
      entry('Launch', [{ connection_id: 'inst-local', kind: 'chat', profile: 'default', resource_id: 'root-1' }])
    ])
    const row = makeSessionInfo({
      _lineage_root_id: 'root-1',
      connection_id: 'local',
      id: 'tip-1',
      profile: 'default'
    })

    expect(resolveWorkspaceNameForSession(row, names, connections)).toBe('Launch')
  })

  it('does not match another profile, another device, or a room member', () => {
    const names = buildWorkspaceSessionNameIndex([
      entry('Launch', [
        { connection_id: 'inst-local', kind: 'chat', profile: 'work', resource_id: 'root-1' },
        { connection_id: 'inst-homelab', kind: 'chat', profile: 'default', resource_id: 'root-2' },
        { connection_id: 'inst-local', kind: 'room', profile: 'default', resource_id: 'root-3' }
      ])
    ])
    const byProfile = makeSessionInfo({
      _lineage_root_id: 'root-1',
      connection_id: 'local',
      id: 'a',
      profile: 'default'
    })
    const byDevice = makeSessionInfo({
      _lineage_root_id: 'root-2',
      connection_id: 'local',
      id: 'b',
      profile: 'default'
    })
    const room = makeSessionInfo({
      _lineage_root_id: 'root-3',
      connection_id: 'local',
      id: 'c',
      profile: 'default'
    })

    expect(resolveWorkspaceNameForSession(byProfile, names, connections)).toBeUndefined()
    expect(resolveWorkspaceNameForSession(byDevice, names, connections)).toBeUndefined()
    expect(resolveWorkspaceNameForSession(room, names, connections)).toBeUndefined()
  })
})
