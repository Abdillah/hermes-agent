import { useChatHeaderIdentity } from '@/components/chat-header-identity-slot'
import { resolveChatAgent } from '@/lib/chat-agent-identity'
import { useStoresSelector } from '@/lib/use-session-slice'
import { $activeConnectionId } from '@/store/connections'
import { $fleetRoster } from '@/store/fleet-roster'
import { $profiles } from '@/store/profile'
import { $projectTree, allProjectTreeSessions } from '@/store/project-tree'
import {
  $cronSessions,
  $messagingSessions,
  $sessions,
  $unlistedSessionOwnerRows,
  ownerLookupSessionRows,
  sessionMatchesStoredId
} from '@/store/session'
import { $sessionTiles } from '@/store/session-states'
import type { SessionInfo } from '@/types/hermes'

const AGENT_STORES = [
  $activeConnectionId,
  $fleetRoster,
  $profiles,
  $projectTree,
  $sessions,
  $cronSessions,
  $messagingSessions,
  $unlistedSessionOwnerRows,
  $sessionTiles
]

function sessionRowFor(sessionId: string): SessionInfo | undefined {
  if (!sessionId) {
    return undefined
  }

  const listed = ownerLookupSessionRows().find(row => sessionMatchesStoredId(row, sessionId))

  if (listed) {
    return listed
  }

  const treeRow = allProjectTreeSessions().find(row => sessionMatchesStoredId(row, sessionId))

  if (treeRow) {
    return treeRow
  }

  // Drafts and hidden canonical chats may have no listed row yet; the tile's
  // recorded owner route still names the profile that serves the chat.
  const tile = $sessionTiles.get().find(candidate => candidate.storedSessionId === sessionId)
  const profile = tile?.ownerRoute?.profile?.trim() || tile?.ownerProfile?.trim()

  if (!profile) {
    return undefined
  }

  return {
    connection_id: tile?.ownerRoute?.connectionId,
    id: sessionId,
    profile
  } as SessionInfo
}

function coreAgentTitle(sessionId: string): string | null {
  const row = sessionRowFor(sessionId)

  if (!row) {
    return null
  }

  return (
    resolveChatAgent({
      activeConnectionId: $activeConnectionId.get(),
      profiles: $profiles.get(),
      roster: $fleetRoster.get(),
      sessionId,
      sessions: [row]
    })?.title ?? null
  )
}

/**
 * The owning agent's name as a quiet suffix on a chat tab. A contributed chat
 * identity (Bot Mode's roster name) wins; otherwise the chat row's profile
 * resolves through the same agent identity the header chip uses. Omitted when
 * it would just repeat the tab's own title (e.g. a canonical Bot Chat whose
 * tab already reads as its bot).
 */
export function SessionTabAgentName({ sessionId, title }: { sessionId: string; title?: string }) {
  const contributed = useChatHeaderIdentity({ sessionId, title: title ?? '' })
  const coreTitle = useStoresSelector(AGENT_STORES, () => coreAgentTitle(sessionId))
  const label = contributed?.title?.trim() || coreTitle?.trim()

  if (!label || (title?.trim() && title.trim() === label)) {
    return null
  }

  return <span data-slot="session-tab-agent">{label}</span>
}
