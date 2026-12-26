import { describe, expect, it } from 'vitest'

import type { DesktopRegistryConnection } from '@/global'

import { connectionForInstallId, connectionLabelForInstallId, installIdForConnection } from './resolve'

const conn = (patch: Partial<DesktopRegistryConnection>): DesktopRegistryConnection =>
  ({
    authMode: 'token',
    id: 'local',
    kind: 'local',
    label: 'This device',
    tokenPreview: null,
    tokenSet: false,
    ...patch
  }) as DesktopRegistryConnection

const REGISTRY = [
  conn({ id: 'local', label: 'This device', installId: 'inst-local' }),
  conn({ id: 'conn_8f2', label: 'Homelab', installId: 'inst-homelab', kind: 'remote' }),
  conn({ id: 'conn_41d', label: 'Home server', installId: 'inst-homelab', kind: 'remote' })
]

describe('workspace install-id resolution', () => {
  it('stores the stable install id, never the per-Desktop registry id', () => {
    expect(installIdForConnection(REGISTRY, 'conn_8f2')).toBe('inst-homelab')
    expect(installIdForConnection(REGISTRY, 'local')).toBe('inst-local')
    expect(installIdForConnection(REGISTRY, null)).toBe('local')
    expect(installIdForConnection(null, 'conn_unknown')).toBe('conn_unknown')
  })

  it('resolves an install id back to a local registry connection', () => {
    expect(connectionForInstallId(REGISTRY, 'inst-homelab')).toBe('conn_8f2')
    expect(connectionForInstallId(REGISTRY, 'inst-missing')).toBeNull()
    expect(connectionForInstallId(REGISTRY, 'local')).toBe('local')
  })

  it('shows the connection label for an install id, with fallback for ghosts', () => {
    expect(connectionLabelForInstallId(REGISTRY, 'inst-homelab', 'researcher')).toBe('Homelab')
    expect(connectionLabelForInstallId(REGISTRY, 'inst-missing', 'researcher')).toBe('researcher')
  })

  it('is stable across Desktops: same install id resolves under different registry ids', () => {
    // Desktop B registered the same physical gateway under a different id/label.
    const otherDesktop = [conn({ id: 'conn_zz9', label: 'server', installId: 'inst-homelab', kind: 'remote' })]
    expect(connectionForInstallId(otherDesktop, 'inst-homelab')).toBe('conn_zz9')
    expect(connectionLabelForInstallId(otherDesktop, 'inst-homelab', 'x')).toBe('server')
  })
})
