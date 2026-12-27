import { describe, expect, it } from 'vitest'

import type { DesktopConnectionsRegistry } from '@/global'

import {
  buildWorkspaceListTargets,
  mergeWorkspaceEntries,
  resolveSelectedWorkspace,
  workspaceEntryKey,
  type WorkspaceWire
} from './model'

const registry: DesktopConnectionsRegistry = {
  version: 1,
  primary: 'local',
  secureTokenStorage: false,
  connections: [
    { id: 'local', kind: 'local', label: 'This device', installId: 'inst-local', tokenPreview: null, tokenSet: false },
    { id: 'homelab', kind: 'remote', label: 'Homelab', installId: 'inst-home', tokenPreview: null, tokenSet: true },
    {
      id: 'lab-alias',
      kind: 'remote',
      label: 'Homelab alias',
      installId: 'inst-home',
      tokenPreview: null,
      tokenSet: true
    }
  ]
}

const workspace = (id: string, name = id): WorkspaceWire => ({
  id,
  slug: id,
  name,
  goal: '',
  archived: false,
  created_at: 1,
  members: []
})

describe('buildWorkspaceListTargets', () => {
  it('queries one shared-DB target per device even across several profiles, collapsing install-id aliases', () => {
    const targets = buildWorkspaceListTargets({
      activeConnectionId: 'local',
      activeProfile: 'researcher',
      agents: [
        { connectionId: 'local', profile: 'default', gateway: 'This device' },
        { connectionId: 'local', profile: 'researcher', gateway: 'This device' },
        { connectionId: 'homelab', profile: 'default', gateway: 'Homelab' }
      ],
      fallbackLocalLabel: 'Hermes machine',
      registry
    })

    expect(targets.map(target => target.connectionKey).sort()).toEqual(['homelab', 'local'])
    const local = targets.find(target => target.connectionKey === 'local')!
    expect(local.profile).toBe('researcher')
    expect(local.installId).toBe('inst-local')
    expect(targets.some(target => target.connectionKey === 'lab-alias')).toBe(false)
  })

  it('keeps a registered device probeable before its roster agents arrive and always includes the active target', () => {
    const targets = buildWorkspaceListTargets({
      activeConnectionId: null,
      activeProfile: 'default',
      agents: [],
      fallbackLocalLabel: 'Hermes machine',
      registry
    })

    expect(targets.map(target => target.connectionKey).sort()).toEqual(['homelab', 'local'])
    expect(targets.find(target => target.connectionKey === 'local')).toMatchObject({
      connectionId: 'local',
      deviceLabel: 'This device',
      profile: 'default'
    })
  })
})

describe('mergeWorkspaceEntries / resolveSelectedWorkspace', () => {
  it('keys workspaces by device authority plus id so same-id workspaces on two devices stay distinct', () => {
    const targets = buildWorkspaceListTargets({
      activeConnectionId: 'local',
      activeProfile: 'default',
      agents: [
        { connectionId: 'local', profile: 'default', gateway: 'This device' },
        { connectionId: 'homelab', profile: 'default', gateway: 'Homelab' }
      ],
      fallbackLocalLabel: 'Hermes machine',
      registry
    })
    const entries = mergeWorkspaceEntries(targets, [[workspace('w_same', 'Local')], [workspace('w_same', 'Remote')]])

    expect(entries).toHaveLength(2)
    expect(new Set(entries.map(entry => entry.key)).size).toBe(2)
    expect(entries[0].key).toBe(workspaceEntryKey('inst-local', 'w_same'))
    expect(entries[1].key).toBe(workspaceEntryKey('inst-home', 'w_same'))
    expect(entries[1].authority.deviceLabel).toBe('Homelab')
  })

  it('resolves a stale owner key by unique workspace id, else falls back to the first workspace', () => {
    const targets = buildWorkspaceListTargets({
      activeConnectionId: 'local',
      activeProfile: 'default',
      agents: [{ connectionId: 'local', profile: 'default', gateway: 'This device' }],
      fallbackLocalLabel: 'Hermes machine',
      registry
    })
    const entries = mergeWorkspaceEntries(targets, [[workspace('w_one'), workspace('w_two')]])

    expect(resolveSelectedWorkspace(entries, workspaceEntryKey('old-owner', 'w_two'))?.workspace.id).toBe('w_two')
    expect(resolveSelectedWorkspace(entries, 'w_missing')?.workspace.id).toBe('w_one')
    expect(resolveSelectedWorkspace([], 'w_one')).toBeNull()
  })
})
