import { host } from '@hermes/plugin-sdk'

import type { CanonicalGroupBinding, CanonicalRoomMember } from './canonical-groups'
import { fill } from './group-room-ui'
import { botWorkspaceOwnerKey, requestForBot } from './routing'
import type { CanonicalSession, ProfileRoute, RosterRow } from './types'

export interface MemberSessionCopy {
  memberSessionTitle: string
  memberSessionNotStarted: string
  memberSessionOpenFailed: string
}

/** The gateway title of a member's hidden room-plumbing session. */
export const roomSessionTitle = (roomId: string) => `Group: ${roomId}`

/** Peer members run their session on another gateway; only a member seated
 *  on this room's own connection has a session this Desktop can open. */
export const isLocalRoomMember = (member: CanonicalRoomMember) => member.target?.kind !== 'peer'

const memberName = (member: CanonicalRoomMember) => member.display_name || member.handle || member.member_id

function memberRoute(binding: CanonicalGroupBinding, member: CanonicalRoomMember): ProfileRoute {
  return {
    connectionId: binding.connectionId,
    mode: binding.connectionId === 'local' ? 'local' : 'remote',
    profile: member.profile,
    targetProfile: member.profile
  }
}

/**
 * Reveal a member's hidden room session as a read-only viewer tab.
 *
 * The session row stays hidden (never unhidden, never listed): the tab
 * lands in the Bots workspace beside the room, titled with the member's
 * name + "(hidden)" so the plumbing session can't be mistaken for a chat
 * with the bot. `readOnly` is recorded by the SDK before the resume, so
 * the live stream (tool rows, reasoning, text as the turn runs) is visible
 * but no prompt can be sent into a session the room driver owns.
 */
export async function openMemberRoomSession(
  binding: CanonicalGroupBinding,
  member: CanonicalRoomMember,
  copy: MemberSessionCopy
): Promise<void> {
  const name = memberName(member)
  const route = memberRoute(binding, member)
  const bot = { name: member.profile, route, sourceScoped: true } as Partial<RosterRow>

  try {
    const title = roomSessionTitle(binding.roomId)
    const res = await requestForBot<{ sessions?: Array<CanonicalSession & { session_id?: string }> }>(
      bot,
      'session.list',
      { profile: member.profile, title, include_hidden: true, limit: 1 },
      { spawnPriority: 'foreground' }
    )
    const row = (res?.sessions ?? []).find(candidate => candidate.title === title || candidate.root_title === title)
    const storedId = row?.resolved_id || row?.session_id || row?.id

    if (!storedId) {
      host.notify?.({ kind: 'info', message: fill(copy.memberSessionNotStarted, { name }) })

      return
    }

    if (typeof host.openSession !== 'function') {
      throw new Error('This Hermes Desktop version cannot open stored sessions')
    }

    await host.openSession(String(storedId), {
      route,
      profile: member.profile,
      intent: 'tab',
      awaitHydration: true,
      forceResume: true,
      keepAllProfilesScope: true,
      readOnly: true,
      retryHydrationTimeoutOnce: true,
      tabTitle: fill(copy.memberSessionTitle, { name }),
      workspaceMode: 'bots',
      workspaceOwnerKey: botWorkspaceOwnerKey(bot as RosterRow)
    })
  } catch (error) {
    host.notifyError?.(error, fill(copy.memberSessionOpenFailed, { name }))
  }
}
