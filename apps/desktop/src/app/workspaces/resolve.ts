import type { DesktopRegistryConnection } from '@/global'

/**
 * Install-id resolution for Workspace memberships (design/20261226-workspaces.md H6).
 * Membership rows store the owning gateway's stable `install_id`; each Desktop
 * resolves it back to its own registry connection (for routing) and label (for UI).
 * The `'local'` sentinel is relative to the viewing Desktop and is therefore
 * never stored; it only appears here as the pre-enumeration fallback.
 */

export function installIdForConnection(
  connections: readonly DesktopRegistryConnection[] | null | undefined,
  connectionId: string | null | undefined
): string {
  const entry = connections?.find(e => e.id === connectionId)
  return entry?.installId || connectionId || 'local'
}

export function connectionForInstallId(
  connections: readonly DesktopRegistryConnection[] | null | undefined,
  installId: string
): string | null {
  if (installId === 'local') {return 'local'}
  return connections?.find(e => e.installId === installId)?.id ?? null
}

export function connectionLabelForInstallId(
  connections: readonly DesktopRegistryConnection[] | null | undefined,
  installId: string,
  fallback: string
): string {
  const entry = connections?.find(e => e.installId === installId)
  return entry?.label || fallback
}
