import { useStore } from '@nanostores/react'
import { useCallback, useEffect, useMemo } from 'react'

import type { DesktopConnectionsRegistry } from '@/global'
import type { SessionInfo } from '@/hermes'
import { useI18n } from '@/i18n'
import { $connectionsRegistry } from '@/store/connection-registry-state'
import { $activeConnectionId } from '@/store/connections'
import { $activeGatewayProfile } from '@/store/profile'
import { sessionPinId } from '@/store/session'

import { buildWorkspaceListTargets, type WorkspaceAgentLike, type WorkspaceEntry } from './model'
import { $workspaceEntries, ensureWorkspaceList } from './store'

type Connections = DesktopConnectionsRegistry | null | undefined

function normalizeProfile(profile: string | null | undefined): string {
  return (profile ?? '').trim() || 'default'
}

function installIdForConnection(connections: Connections, connectionId: string | null | undefined): string {
  const match = connections?.connections?.find(
    connection => connection.id === connectionId || connection.installId === connectionId
  )

  return match?.installId || connectionId || 'local'
}

function sessionWorkspaceKey(
  installId: string | null | undefined,
  profile: string | null | undefined,
  root: string
): string {
  return JSON.stringify([(installId ?? '').trim() || 'local', normalizeProfile(profile), root])
}

/** The workspace names a chat belongs to, keyed by the member identity a session row matches:
 *  install id · profile · lineage root. A chat belongs to one workspace; the first wins. */
export function buildWorkspaceSessionNameIndex(entries: readonly WorkspaceEntry[]): ReadonlyMap<string, string> {
  const names = new Map<string, string>()

  for (const entry of entries) {
    for (const member of entry.workspace.members) {
      if (member.kind !== 'chat') {
        continue
      }

      const key = sessionWorkspaceKey(member.connection_id, member.profile, member.resource_id)

      if (!names.has(key)) {
        names.set(key, entry.workspace.name)
      }
    }
  }

  return names
}

export function resolveWorkspaceNameForSession(
  row: SessionInfo,
  names: ReadonlyMap<string, string>,
  connections: Connections
): string | undefined {
  if (names.size === 0) {
    return undefined
  }

  const installId = installIdForConnection(connections, row.connection_id)

  return names.get(sessionWorkspaceKey(installId, row.profile, sessionPinId(row)))
}

/** Workspace names for Chats sidebar rows. Loads the shared Workspaces list once (cached across
 *  route mounts) and resolves a row to its workspace's name. */
export function useChatWorkspaceNames(agents: readonly WorkspaceAgentLike[]): (row: SessionInfo) => string | undefined {
  const { t } = useI18n()
  const connections = useStore($connectionsRegistry)
  const activeConnectionId = useStore($activeConnectionId)
  const activeProfile = useStore($activeGatewayProfile)
  const entries = useStore($workspaceEntries)
  const fallbackLocalLabel = t.settings.gateway.webappHostTitle
  const targets = useMemo(
    () =>
      buildWorkspaceListTargets({
        activeConnectionId,
        activeProfile,
        agents,
        fallbackLocalLabel,
        registry: connections
      }),
    [activeConnectionId, activeProfile, agents, connections, fallbackLocalLabel]
  )

  useEffect(() => {
    void ensureWorkspaceList(targets)
  }, [targets])

  const names = useMemo(() => buildWorkspaceSessionNameIndex(entries), [entries])

  return useCallback(
    (row: SessionInfo) => resolveWorkspaceNameForSession(row, names, connections),
    [connections, names]
  )
}
