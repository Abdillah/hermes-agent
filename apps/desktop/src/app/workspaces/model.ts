import type { DesktopConnectionsRegistry } from '@/global'

/**
 * Workspace wire + aggregation model (design/20261226-workspaces.md).
 *
 * `workspaces.*` lives in the host/device-shared `projects.db`: every profile on
 * one connection sees the same list, while different connections are different
 * devices. The UI lists every device's workspaces together, keyed by the
 * device/owner identity plus the workspace id, and keeps the authority target
 * that answered so mutations route back to the workspace's source device.
 */

export const DEFAULT_WORKSPACE_ICON = 'folder-library'

export interface WorkspaceWireMember {
  kind: 'chat' | 'room'
  connection_id: string
  profile: string
  resource_id: string
  added_at?: number
}

export interface WorkspaceWire {
  id: string
  slug: string
  name: string
  goal: string
  icon?: string | null
  color?: string | null
  archived: boolean
  created_at: number
  members: WorkspaceWireMember[]
}

export interface WorkspaceListTarget {
  /** Stable device/owner identity used in workspace keys: install id when known, else connection key. */
  ownerKey: string
  /** Normalized connection key (`local` for the untagged pool / primary local connection). */
  connectionKey: string
  /** Route handed to `requestGatewayForAgent` (null preserves the legacy local pool route). */
  connectionId: string | null
  profile: string
  deviceLabel: string
  installId: string
}

export interface WorkspaceEntry {
  key: string
  workspace: WorkspaceWire
  authority: WorkspaceListTarget
}

export interface WorkspaceAppearancePatch {
  color?: null | string
  icon?: null | string
}

export interface WorkspaceAgentLike {
  connectionId: string | null
  profile: string
  targetProfile?: string
  gateway: string
}

/** Normalized machine key for routing/grouping (`null`/empty/`local` share one pool). */
export function workspaceConnectionKey(connectionId: string | null | undefined): string {
  const trimmed = (connectionId ?? '').trim()
  return !trimmed || trimmed === 'local' ? 'local' : trimmed
}

function normalizeProfile(profile: string | null | undefined): string {
  return (profile ?? '').trim() || 'default'
}

/** Stable per-workspace key across every device. */
export function workspaceEntryKey(ownerKey: string, workspaceId: string): string {
  return JSON.stringify([ownerKey, workspaceId])
}

/** React/list identity for one membership row. */
export function workspaceMemberKey(member: WorkspaceWireMember): string {
  return JSON.stringify([member.connection_id, member.profile, member.resource_id, member.kind])
}

function installIdForConnection(
  connections: readonly NonNullable<DesktopConnectionsRegistry['connections']>[number][] | null | undefined,
  connectionId: string | null | undefined
): string {
  const entry = connections?.find(connection => connection.id === connectionId)
  return entry?.installId || connectionId || 'local'
}

function agentProfile(agent: WorkspaceAgentLike): string {
  return normalizeProfile(agent.targetProfile || agent.profile)
}

function sameConnection(left: string | null | undefined, right: string | null | undefined): boolean {
  return workspaceConnectionKey(left) === workspaceConnectionKey(right)
}

interface TargetBuildInput {
  activeConnectionId: string | null
  activeProfile: string
  agents: readonly WorkspaceAgentLike[]
  fallbackLocalLabel: string
  registry: DesktopConnectionsRegistry | null
}

/**
 * One list target per device/backend: the shared `projects.db` means profiles on
 * the same connection are not separate authorities, while distinct connections
 * may be distinct devices. Duplicate registry entries for one physical backend
 * (same install id) collapse to their first/most authoritative registration.
 */
export function buildWorkspaceListTargets({
  activeConnectionId,
  activeProfile,
  agents,
  fallbackLocalLabel,
  registry
}: TargetBuildInput): WorkspaceListTarget[] {
  const connections = registry?.connections
  const targets = new Map<string, WorkspaceListTarget>()
  const connectionKeys = new Set<string>()
  const activeKey = workspaceConnectionKey(activeConnectionId)
  const activeProfileKey = normalizeProfile(activeProfile)

  const addTarget = (connectionId: string | null, profile: string, deviceLabel: string, installId?: string) => {
    const connectionKey = workspaceConnectionKey(connectionId)
    const resolvedInstall = installId || installIdForConnection(connections, connectionId)
    const ownerKey = resolvedInstall || connectionKey

    if (targets.has(ownerKey) || connectionKeys.has(connectionKey)) {
      return
    }

    connectionKeys.add(connectionKey)
    targets.set(ownerKey, {
      ownerKey,
      connectionKey,
      connectionId,
      profile: normalizeProfile(profile),
      deviceLabel:
        deviceLabel.trim() ||
        connections?.find(connection => connection.id === connectionId)?.label ||
        (connectionKey === 'local' ? fallbackLocalLabel : connectionKey),
      installId: resolvedInstall
    })
  }

  // Agents are the richest source: every profile on every machine the roster
  // knows. One profile per connection is enough to read the shared DB.
  const agentsByConnection = new Map<string, WorkspaceAgentLike[]>()
  for (const agent of agents) {
    const key = workspaceConnectionKey(agent.connectionId)
    const group = agentsByConnection.get(key)
    if (group) {
      group.push(agent)
    } else {
      agentsByConnection.set(key, [agent])
    }
  }

  for (const [connectionKey, group] of agentsByConnection) {
    const activeMatch =
      connectionKey === activeKey
        ? group.find(
            agent => normalizeProfile(agent.profile) === activeProfileKey || agentProfile(agent) === activeProfileKey
          )
        : undefined
    const preferred = activeMatch ?? group[0]
    const registered = connections?.find(connection => workspaceConnectionKey(connection.id) === connectionKey)
    addTarget(
      preferred.connectionId,
      agentProfile(preferred),
      registered?.label || preferred.gateway,
      registered?.installId
    )
  }

  // Registered connections whose roster row has not arrived yet still get one
  // probe so a reachable device's workspaces are never hidden behind roster lag.
  for (const connection of connections ?? []) {
    addTarget(
      connection.id,
      connection.kind === 'ssh' && connection.remoteProfile
        ? connection.remoteProfile
        : workspaceConnectionKey(connection.id) === activeKey
          ? activeProfileKey
          : normalizeProfile(connection.remoteProfile),
      connection.label,
      connection.installId
    )
  }

  // The active/current target always exists, even with an empty roster (Webapp,
  // boot) — new workspaces are assigned there and its list is still loaded.
  if (!connectionKeys.has(activeKey)) {
    const registered = connections?.find(connection => workspaceConnectionKey(connection.id) === activeKey)
    addTarget(
      activeConnectionId,
      activeProfileKey,
      registered?.label || (activeKey === 'local' ? fallbackLocalLabel : activeKey),
      registered?.installId
    )
  }

  return [...targets.values()]
}

/** Merge per-target list answers into keyed entries, preserving target/list order. */
export function mergeWorkspaceEntries(
  targets: readonly WorkspaceListTarget[],
  results: readonly (readonly WorkspaceWire[] | undefined)[]
): WorkspaceEntry[] {
  const entries: WorkspaceEntry[] = []

  targets.forEach((authority, index) => {
    for (const workspace of results[index] ?? []) {
      entries.push({
        key: workspaceEntryKey(authority.ownerKey, workspace.id),
        workspace,
        authority
      })
    }
  })

  return entries
}

/** Find the persisted selection key, tolerating an owner-key change (install id added later). */
export function resolveSelectedWorkspace(
  entries: readonly WorkspaceEntry[],
  selectedKey: string | null | undefined
): WorkspaceEntry | null {
  if (selectedKey) {
    const exact = entries.find(entry => entry.key === selectedKey)

    if (exact) {
      return exact
    }

    let workspaceId = selectedKey
    try {
      const parsed: unknown = JSON.parse(selectedKey)
      if (Array.isArray(parsed) && typeof parsed[1] === 'string') {
        workspaceId = parsed[1]
      }
    } catch {
      // Plain workspace ids are accepted too.
    }

    const byId = entries.filter(entry => entry.workspace.id === workspaceId)

    if (byId.length === 1) {
      return byId[0]
    }
  }

  return entries[0] ?? null
}
