import type { SessionInfo } from '@/hermes'
import { agentSidebarKey } from '@/store/agent-sidebar-preferences'
import { machineOrderKey } from '@/store/portal-agent-order'
import { knownSessionOwner } from '@/store/session'
import type { SessionTile } from '@/store/session-states'

import { tileOwnerRoute } from '../../session-tile-owner'
import { agentKey, type SimplifiedAgent } from '../use-simplified-agents'

/** The Chat list's scope value that shows every agent (`$portalChatScope`). Any other stored value
 *  is an `agentSidebarKey`. */
export const ALL_AGENTS_SCOPE = 'all'

/** One machine's agents inside the scope switcher: the devices the menu groups agents under. */
export interface ChatScopeMachineGroup {
  key: string
  label: string
  agents: SimplifiedAgent[]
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

/** The Chats list's effective scope: an `agentSidebarKey`, or null for All agents.
 *  A remembered choice wins; first run (or a scope whose agent is gone) follows the focused chat's
 *  agent, else All agents. */
export function resolveChatScopeKey(
  stored: null | string,
  agents: readonly SimplifiedAgent[],
  focusedKey: null | string
): null | string {
  if (stored === ALL_AGENTS_SCOPE) {
    return null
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

/** Agents grouped by machine, keeping the given order (`agents` is already sorted): the scope
 *  switcher's device groups. */
export function groupAgentsByMachine(agents: readonly SimplifiedAgent[]): ChatScopeMachineGroup[] {
  const groups = new Map<string, ChatScopeMachineGroup>()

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
