import type { GatewayGroupRoom } from '@/plugins/hermes-bots/canonical-group-registry'
import type { CanonicalRoomMember } from '@/plugins/hermes-bots/canonical-groups'
import type { RosterRow } from '@/plugins/hermes-bots/types'
import { agentSidebarKey } from '@/store/agent-sidebar-preferences'
import { machineOrderKey } from '@/store/portal-agent-order'

import { ALL_AGENTS_SCOPE, deviceScopeMachineKey } from './chat-scope'

/** One group-chat member as the scope predicate sees it: the profile inside the room and the
 *  connection(s) that serve it. A peer pinned by install id can match more than one saved address
 *  for the same backend. */
export interface GroupChatMemberOwner {
  connectionIds: readonly (null | string)[]
  profile: string
}

export interface GroupChatInstallEntry {
  connectionId?: null | string
  installId?: null | string
}

const INSTALL_PREFIX = 'install:'

function installKey(value: null | string | undefined): string {
  const trimmed = (value ?? '').trim()

  return trimmed.startsWith(INSTALL_PREFIX) ? trimmed.slice(INSTALL_PREFIX.length) : trimmed
}

function stringValue(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/** Stable backend identity (`install_id`) → the saved connection ids that reach it. */
export function buildInstallConnectionMap(entries: Iterable<GroupChatInstallEntry>): Map<string, string[]> {
  const map = new Map<string, string[]>()

  for (const entry of entries) {
    const key = installKey(entry.installId)
    const connectionId = (entry.connectionId ?? '').trim()

    if (!key || !connectionId) {
      continue
    }

    const ids = map.get(key)

    if (!ids) {
      map.set(key, [connectionId])
    } else if (!ids.includes(connectionId)) {
      ids.push(connectionId)
    }
  }

  return map
}

/** Whether a room with these members belongs to the Chat sidebar's current scope: All agents keeps
 *  every room, a device scope needs a member on that device, and an agent scope needs that exact
 *  member profile. Empty membership belongs to no scoped view. */
export function groupChatMatchesScope(
  owners: readonly GroupChatMemberOwner[],
  scopeKey: null | string | undefined
): boolean {
  if (!scopeKey || scopeKey === ALL_AGENTS_SCOPE) {
    return true
  }

  const deviceKey = deviceScopeMachineKey(scopeKey)

  if (deviceKey) {
    return owners.some(owner => owner.connectionIds.some(connectionId => machineOrderKey(connectionId) === deviceKey))
  }

  return owners.some(owner =>
    owner.connectionIds.some(connectionId => agentSidebarKey({ connectionId, profile: owner.profile }) === scopeKey)
  )
}

function canonicalMemberOwner(
  member: CanonicalRoomMember,
  roomConnectionId: string | null,
  installConnections: ReadonlyMap<string, readonly string[]>
): GroupChatMemberOwner {
  const target = member.target
  const kind = stringValue(target?.kind)
  const profile = stringValue(target?.profile) || member.profile || member.handle || member.member_id || 'default'

  if (kind === 'peer') {
    const install = installKey(stringValue(target?.installation_id) || stringValue(target?.peer_id))

    return {
      connectionIds: (install && installConnections.get(install)) || [],
      profile
    }
  }

  return { connectionIds: [roomConnectionId], profile }
}

/** The members of one canonical gateway room, with local seats on the room's own connection and
 *  peer seats resolved through their pinned install id. */
export function canonicalGroupRoomOwners(
  room: Pick<GatewayGroupRoom, 'binding' | 'members'>,
  installConnections: ReadonlyMap<string, readonly string[]>
): GroupChatMemberOwner[] {
  return room.members.map(member => canonicalMemberOwner(member, room.binding.connectionId ?? null, installConnections))
}

/** The members of one Desktop-driven (legacy) group room. A mirrored descriptor's connection id is
 *  another Desktop's name, so only its install id can place it; an unresolved mirrored member is not
 *  guessed onto this machine. */
export function legacyGroupChatOwners(
  members: readonly (RosterRow & { mirrored?: boolean })[],
  installConnections: ReadonlyMap<string, readonly string[]>
): GroupChatMemberOwner[] {
  return members.map(member => {
    const route = member.route
    const install = installKey(member.installId)
    const mapped = install ? installConnections.get(install) : undefined
    const connectionIds = mapped?.length
      ? mapped
      : member.mirrored
        ? []
        : [route?.connectionId ?? member.connectionId ?? null]
    const profile = route?.targetProfile || member.targetProfile || route?.profile || member.name || 'default'

    return { connectionIds, profile }
  })
}
