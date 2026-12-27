import type { SessionInfo } from '@/hermes'
import { agentSidebarKey } from '@/store/agent-sidebar-preferences'
import type { PortalAgentDrill } from '@/store/portal-agent-drill'
import { machineOrderKey } from '@/store/portal-agent-order'
import { knownSessionOwner } from '@/store/session'
import type { SessionTile } from '@/store/session-states'

import { tileOwnerRoute } from '../../session-tile-owner'
import { agentKey, type SimplifiedAgent } from '../use-simplified-agents'

/** The Chat list's scope value that shows every agent (`$portalChatScope`). */
export const ALL_AGENTS_SCOPE = 'all'

/** A device-level scope value (`device:<machineKey>`): filters to one device and drills to its
 *  agent list when the sidebar is in drill-down mode. */
export const DEVICE_SCOPE_PREFIX = 'device:'

export function deviceScopeKey(machineKey: string): string {
  return `${DEVICE_SCOPE_PREFIX}${machineKey}`
}

export function deviceScopeMachineKey(scope: null | string | undefined): null | string {
  if (!scope || !scope.startsWith(DEVICE_SCOPE_PREFIX)) {
    return null
  }

  return scope.slice(DEVICE_SCOPE_PREFIX.length) || null
}

/** One device in the scope tree and the agents filed under it (one indent level). */
export interface ChatScopeMachineGroup {
  key: string
  label: string
  agents: SimplifiedAgent[]
}

export interface ChatScopeDevice {
  key: string
  label: string
}

/** The agent the focused chat belongs to: its tile's owner, else its row's, else the active one. */
export function viewedAgentKey(input: {
  activeConnection: null | string
  activeProfile: string
  allSessions: SessionInfo[]
  focused: null | string
  owner: null | string
  tiles: SessionTile[]
}): string {
  const { focused } = input
  const viewedOwner = focused
    ? (tileOwnerRoute(input.tiles, input.allSessions, focused) ?? knownSessionOwner(input.allSessions, focused))
    : undefined

  const viewedProfile =
    typeof viewedOwner === 'string'
      ? viewedOwner
      : viewedOwner?.targetProfile || viewedOwner?.profile || input.activeProfile

  const viewedConnection =
    viewedOwner && typeof viewedOwner === 'object' ? viewedOwner.connectionId : (input.activeConnection ?? input.owner)

  return agentSidebarKey({ connectionId: viewedConnection, profile: viewedProfile })
}

/** The focused chat's own agent key, or null when no chat is focused (or its owner is unknown).
 *  The scope's first-run fallback: no chat on screen means All agents. */
export function focusedChatAgentKey(input: {
  allSessions: SessionInfo[]
  focused: null | string
  owner: null | string
  tiles: SessionTile[]
}): null | string {
  const { focused } = input

  if (!focused) {
    return null
  }

  const viewedOwner =
    tileOwnerRoute(input.tiles, input.allSessions, focused) ?? knownSessionOwner(input.allSessions, focused)

  if (!viewedOwner) {
    return null
  }

  if (typeof viewedOwner === 'string') {
    return agentSidebarKey({ connectionId: input.owner, profile: viewedOwner })
  }

  return agentSidebarKey({
    connectionId: viewedOwner.connectionId ?? input.owner,
    profile: viewedOwner.targetProfile || viewedOwner.profile
  })
}

/** The Chats list's effective scope: an `agentSidebarKey`, a device scope, or null for All agents.
 *  A remembered choice wins; first run (or a scope whose agent/device is gone) follows the focused
 *  chat's agent, else All agents. */
export function resolveChatScopeKey(
  stored: null | string,
  agents: readonly SimplifiedAgent[],
  focusedKey: null | string,
  devices: readonly ChatScopeDevice[] = []
): null | string {
  if (stored === ALL_AGENTS_SCOPE) {
    return null
  }

  const deviceKey = deviceScopeMachineKey(stored)

  if (deviceKey) {
    const known =
      devices.some(device => device.key === deviceKey) ||
      agents.some(agent => machineOrderKey(agent.connectionId) === deviceKey)

    if (known) {
      return stored
    }
  }

  const keys = new Set(agents.map(agentKey))

  if (stored && keys.has(stored)) {
    return stored
  }

  if (focusedKey && keys.has(focusedKey)) {
    return focusedKey
  }

  return null
}

/** The drill path a scope selection opens: a device scope enters that device's agent list; an agent
 *  scope enters that agent's session list; All agents returns to the device list. */
export function drillForChatScope(
  scopeKey: null | string | undefined,
  agents: readonly SimplifiedAgent[]
): PortalAgentDrill {
  if (!scopeKey || scopeKey === ALL_AGENTS_SCOPE) {
    return { machine: null, agent: null }
  }

  const deviceKey = deviceScopeMachineKey(scopeKey)

  if (deviceKey) {
    return { machine: deviceKey, agent: null }
  }

  const agent = agents.find(candidate => agentKey(candidate) === scopeKey)

  return agent
    ? { machine: machineOrderKey(agent.connectionId), agent: agentKey(agent) }
    : { machine: null, agent: null }
}

/** Devices seeded from the sidebar's device list (including devices with no agent yet), then any
 *  agent machine not in that list; agents keep the given order under their device. */
export function groupAgentsByMachine(
  agents: readonly SimplifiedAgent[],
  devices: readonly ChatScopeDevice[] = []
): ChatScopeMachineGroup[] {
  const groups = new Map<string, ChatScopeMachineGroup>()

  for (const device of devices) {
    if (!groups.has(device.key)) {
      groups.set(device.key, { key: device.key, label: device.label, agents: [] })
    }
  }

  for (const agent of agents) {
    const key = machineOrderKey(agent.connectionId)
    const existing = groups.get(key)

    if (existing) {
      existing.agents.push(agent)
    } else {
      groups.set(key, { key, label: agent.gateway, agents: [agent] })
    }
  }

  return [...groups.values()]
}
