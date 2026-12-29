import { host, useValue } from '@hermes/plugin-sdk'
import { useStore } from '@nanostores/react'
import { useEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger
} from '@/components/ui/context-menu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { FadeScroll } from '@/components/ui/fade-scroll'
import { RowButton } from '@/components/ui/row-button'
import { Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { MessageSquarePlus, MoreHorizontal, Plus } from '@/lib/icons'
import { botOnConnection } from '@/plugins/hermes-bots/canonical-group-capabilities'
import { useCanonicalGroupLabels } from '@/plugins/hermes-bots/canonical-group-labels'
import {
  $disbandedGatewayRooms,
  bindGatewayGroupRoom,
  disbandGatewayGroupRoom,
  type GatewayGroupRoom,
  useGatewayGroupRoomRead
} from '@/plugins/hermes-bots/canonical-group-registry'
import { CanonicalGroupRow } from '@/plugins/hermes-bots/canonical-group-row'
import { CreateGroupChatDialog } from '@/plugins/hermes-bots/create-dialog'
import { $botMeta, $lastRoster } from '@/plugins/hermes-bots/data'
import { $groupChats, $groupChatWorkspace } from '@/plugins/hermes-bots/group-chat'
import { disbandGroupChat, openGroupChat } from '@/plugins/hermes-bots/group-chat-view'
import { groupChatMemberBots, groupChatNames } from '@/plugins/hermes-bots/group-membership'
import { toggleGroupChatPinned } from '@/plugins/hermes-bots/group-pin'
import { useBots } from '@/plugins/hermes-bots/i18n'
import type { RosterRow } from '@/plugins/hermes-bots/types'
import { $portalGroupChatsSectionOpen, $portalPinnedGroupChats } from '@/store/agent-sidebar-preferences'
import { confirm } from '@/store/confirm'
import { $connectionsRegistry } from '@/store/connection-registry-state'
import { $fleetRoster } from '@/store/fleet-roster'
import { $activeGatewayProfile } from '@/store/profile'
import { $seenGroupRooms } from '@/store/seen-group-rooms'
import { noteUserSessionOpen } from '@/store/session-open-intent'

import {
  buildInstallConnectionMap,
  canonicalGroupRoomOwners,
  groupChatMatchesScope,
  legacyGroupChatOwners
} from './group-chat-scope'
import { PortalSectionHeader } from './portal-section-header'

/** Opening a group chat is an explicit user open, so a narrow Chats drawer dismisses itself. */
function openGroupChatForUser(...args: Parameters<typeof openGroupChat>): void {
  noteUserSessionOpen()
  openGroupChat(...args)
}

/** The group chats a search answers with: every one while nothing is typed. */
export interface GroupChatMatches {
  rooms: GatewayGroupRoom[]
  names: string[]
}

/**
 * The gateway rooms this section lists. `useGatewayGroupRooms` reads the active agent's store, and a
 * room lives in the store of the agent that made it; this section is not one agent's, so it also
 * keeps the rooms it saw while another agent of this machine was the active one. A room's own agent
 * is the authority on it: once that agent's list no longer has it, or the agent itself is gone, it
 * goes. Agents never opened in this window list nothing here until they are.
 */
function useSeenGatewayRooms(): GatewayGroupRoom[] {
  const { rooms: current, unreadProfiles: unreadAgents } = useGatewayGroupRoomRead()
  const connectionId = useValue(host.state.connectionId)
  const profile = useStore($activeGatewayProfile)
  const roster = useStore($lastRoster)
  const disbanded = useStore($disbandedGatewayRooms)
  // One row a room: a backend with a single store lists the same rooms under every agent.
  const ids = new Set(current.map(room => room.room.room_id))
  // This machine's agents. None means its roster has not been read yet: a machine has at least one.
  const agents = new Set(roster.filter(row => botOnConnection(row, connectionId)).map(row => row.name))

  // Read as the section renders and never subscribed to, here or anywhere: the write below runs on
  // every render, and a subscriber would turn it into a loop.
  const earlier = $seenGroupRooms.get().filter(
    room =>
      // A host-wide read lists every agent's rooms: one it left out is gone, unless that agent's
      // rooms could not be read this time (then what was seen stays until a read reaches it).
      (!unreadAgents || unreadAgents.includes(room.binding.profile)) &&
      room.binding.connectionId === connectionId &&
      // The active agent's rooms come from the read, unless that agent is the one it missed.
      (room.binding.profile !== profile || Boolean(unreadAgents?.includes(profile))) &&
      (!agents.size || agents.has(room.binding.profile)) &&
      !ids.has(room.room.room_id) &&
      !disbanded.has(room.key)
  )

  // Newest first, whichever agent is active: opening another agent does not reorder the rows.
  const rooms = [...earlier, ...current].sort((a, b) => b.updatedAt - a.updatedAt || a.key.localeCompare(b.key))

  useEffect(() => $seenGroupRooms.set(rooms))

  return rooms
}

/** Bot Mode's hooks (the gateway room list polls): call only while that plugin is loaded. */
export function useGroupChatMatches(query: string, scopeKey: null | string = null): GroupChatMatches {
  const meta = useStore($botMeta)
  const rooms = useStore($groupChats)
  const roster = useStore($lastRoster)
  const fleetRoster = useStore($fleetRoster)
  const registry = useStore($connectionsRegistry)
  const gatewayRooms = useSeenGatewayRooms()
  const needle = query.trim().toLocaleLowerCase()
  const installConnections = buildInstallConnectionMap([
    ...roster.map(row => ({
      connectionId: row.route?.connectionId ?? row.connectionId,
      installId: row.installId
    })),
    ...(fleetRoster?.sources ?? []).map(source => ({
      connectionId: source.connectionId,
      installId: source.installId
    })),
    ...(registry?.connections ?? []).map(connection => ({
      connectionId: connection.id,
      installId: connection.installId
    }))
  ])

  return {
    rooms: gatewayRooms.filter(
      room =>
        room.name.toLocaleLowerCase().includes(needle) &&
        groupChatMatchesScope(canonicalGroupRoomOwners(room, installConnections), scopeKey)
    ),
    names: groupChatNames(meta, rooms).filter(
      name =>
        name.toLocaleLowerCase().includes(needle) &&
        groupChatMatchesScope(
          legacyGroupChatOwners(groupChatMemberBots(name, roster, meta), installConnections),
          scopeKey
        )
    )
  }
}

interface PortalNewGroupChatActionProps {
  variant?: 'plus' | 'chat-plus'
}

/** New group chat: the Group chats section's own action, and the stand-in the Agents header carries
 *  while an empty Group chats stands down (HADESK-132) — creating the first one is never more than
 *  a click away. The section header uses the plain "+" while the Agents stand-in keeps the chat-plus
 *  glyph so it stays distinct from the New agent "+" beside it (HADESK-277). The dialog unmounts as
 *  it closes, so nothing returns focus for it: a dismissal hands focus back to the button, while a
 *  created group chat takes it (create calls onClose, then onCreated). */
export function PortalNewGroupChatAction({ variant = 'plus' }: PortalNewGroupChatActionProps = {}) {
  const b = useBots()
  const roster = useStore($lastRoster)
  const [creating, setCreating] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const created = useRef(false)

  const closeDialog = () => {
    created.current = false
    setCreating(false)
    requestAnimationFrame(() => {
      if (!created.current) {
        trigger.current?.focus()
      }
    })
  }

  const onCreated: typeof openGroupChat = (...args) => {
    created.current = true
    openGroupChatForUser(...args)
  }

  return (
    <>
      <Tip label={b.group.newTitle}>
        <Button
          aria-label={b.group.newTitle}
          className="portal-section-action"
          onClick={() => setCreating(true)}
          ref={trigger}
          size="icon-xs"
          variant="ghost"
        >
          {variant === 'chat-plus' ? <MessageSquarePlus aria-hidden /> : <Plus aria-hidden />}
        </Button>
      </Tip>
      {creating && <CreateGroupChatDialog onClose={closeDialog} onCreated={onCreated} open roster={roster} />}
    </>
  )
}

interface GroupChatRowActionsProps {
  label: string
  onDisband: () => void
  onOpen: () => void
  onTogglePin: () => void
  pinned: boolean
}

/** The hover `…` menu both kinds of Group chat row carry: Open, Pin, then the destructive end action. */
function GroupChatRowActions({ label, onDisband, onOpen, onTogglePin, pinned }: GroupChatRowActionsProps) {
  const b = useBots()

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          aria-label={label}
          className="portal-row-action"
          onClick={event => event.stopPropagation()}
          size="icon-xs"
          variant="ghost"
        >
          <MoreHorizontal aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={onOpen}>{b.canonical.openGroup}</DropdownMenuItem>
        <DropdownMenuItem onSelect={onTogglePin}>{pinned ? b.group.unpinGroup : b.group.pinGroup}</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onDisband} variant="destructive">
          {b.group.disbandAction}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

interface LegacyGroupChatRowProps {
  active: boolean
  group: string
  label: string
  members: RosterRow[]
  onDisband: () => void
  onOpen: () => void
  onTogglePin: () => void
  pinned: boolean
}

/** A Desktop-driven group chat: the same row, hover menu and right-click menu as a gateway room. */
function LegacyGroupChatRow({
  active,
  group,
  label,
  members,
  onDisband,
  onOpen,
  onTogglePin,
  pinned
}: LegacyGroupChatRowProps) {
  const b = useBots()

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div className="portal-session-item" data-actions="" data-pinned={pinned ? '' : undefined}>
          <RowButton aria-current={active ? 'page' : undefined} className="portal-session-row" onClick={onOpen}>
            <Codicon className="portal-group-icon" name="organization" />
            <span className="portal-session-title">
              {pinned && <Codicon aria-hidden className="portal-pinned-icon" name="pinned" />}
              {group}
            </span>
            <span className="portal-session-meta" data-slot="group-chat-meta">
              {b.group.memberCount(members.length)}
            </span>
          </RowButton>
          <GroupChatRowActions
            label={label}
            onDisband={onDisband}
            onOpen={onOpen}
            onTogglePin={onTogglePin}
            pinned={pinned}
          />
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem onSelect={onOpen}>{b.canonical.openGroup}</ContextMenuItem>
        <ContextMenuItem onSelect={onTogglePin}>{pinned ? b.group.unpinGroup : b.group.pinGroup}</ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={onDisband} variant="destructive">
          {b.group.disbandAction}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}

type GroupChatDisbandTarget =
  | { kind: 'canonical'; room: GatewayGroupRoom }
  | { kind: 'legacy'; members: RosterRow[]; name: string }

/** Group rooms sit outside gateway buckets: Desktop-driven rooms may span gateways. Bot Mode owns
 *  them, so the sidebar mounts this only while that plugin is loaded. Nothing to list — no room and
 *  no name, a search included — leaves no section behind (HADESK-132). */
export function PortalGroupChats({ matches }: { matches: GroupChatMatches }) {
  const b = useBots()
  const { t } = useI18n()
  const labels = useCanonicalGroupLabels()
  const roster = useStore($lastRoster)
  const meta = useStore($botMeta)
  const rooms = useStore($groupChats)
  const pinnedKeys = useStore($portalPinnedGroupChats)
  const active = useStore($groupChatWorkspace)
  const open = useStore($portalGroupChatsSectionOpen)
  const { names, rooms: visibleGatewayRooms } = matches

  if (visibleGatewayRooms.length + names.length === 0) {
    return null
  }

  const toggleGatewayPin = (room: GatewayGroupRoom) => {
    const pinned = !pinnedKeys.includes(room.key)
    $portalPinnedGroupChats.set(pinned ? [...pinnedKeys, room.key] : pinnedKeys.filter(key => key !== room.key))
    host.notify({ kind: 'info', message: pinned ? b.group.groupPinned(room.name) : b.group.groupUnpinned(room.name) })
  }

  const toggleLegacyPin = (name: string) => {
    const pinned = toggleGroupChatPinned(name)

    if (pinned !== null) {
      host.notify({ kind: 'info', message: pinned ? b.group.groupPinned(name) : b.group.groupUnpinned(name) })
    }
  }

  const rows = [
    ...visibleGatewayRooms.map(room => ({
      key: `canonical:${room.key}`,
      kind: 'canonical' as const,
      pinned: pinnedKeys.includes(room.key),
      room
    })),
    ...names.map(name => ({
      key: `legacy:${name}`,
      kind: 'legacy' as const,
      members: groupChatMemberBots(name, roster, meta),
      name,
      pinned: Boolean(rooms[name]?.pinned)
    }))
  ].sort((a, b) => Number(b.pinned) - Number(a.pinned))

  // The shell-level confirm() host owns the question: this section lives in the
  // sidebar, which unmounts at the narrow breakpoint, and a locally-mounted
  // dialog would vanish mid-resize.
  const requestDisband = (target: GroupChatDisbandTarget) => {
    const name = target.kind === 'canonical' ? target.room.name : target.name
    const memberCount = target.kind === 'canonical' ? target.room.members.length : target.members.length

    void confirm({
      busyLabel: labels.disbanding,
      confirmLabel: labels.disband,
      description: (
        <span>
          {labels.disbandDescPrefix}
          <span className="font-medium text-foreground">{name}</span>
          {labels.disbandDescSuffix(memberCount)}
        </span>
      ),
      destructive: true,
      doneLabel: labels.disbandDone,
      onConfirm: async () => {
        if (target.kind === 'canonical') {
          await disbandGatewayGroupRoom(target.room, labels.disbanded(target.room.name), labels)
        } else {
          await disbandGroupChat(target.name, target.members)
          host.notify({ kind: 'success', message: labels.disbanded(target.name) })
        }
      },
      title: labels.disbandTitle
    })
  }

  return (
    <section
      aria-label={b.roster.groupChats}
      className="portal-section"
      data-open={open}
      data-slot="group-chats-section"
    >
      <PortalSectionHeader
        action={<PortalNewGroupChatAction />}
        label={b.roster.groupChats}
        onToggle={() => $portalGroupChatsSectionOpen.set(!open)}
        open={open}
      />
      {open && (
        <FadeScroll className="portal-section-scroll" maxHeight="12rem">
          {rows.map(row =>
            row.kind === 'canonical' ? (
              <div
                className="portal-session-item"
                data-actions=""
                data-pinned={row.pinned ? '' : undefined}
                key={row.key}
              >
                <CanonicalGroupRow
                  active={active === row.room.key}
                  onOpen={() => openGroupChatForUser(bindGatewayGroupRoom(row.room), 'key')}
                  pinned={row.pinned}
                  room={row.room}
                />
                <GroupChatRowActions
                  label={t.sidebar.row.sessionActions}
                  onDisband={() => requestDisband({ kind: 'canonical', room: row.room })}
                  onOpen={() => openGroupChatForUser(bindGatewayGroupRoom(row.room), 'key')}
                  onTogglePin={() => toggleGatewayPin(row.room)}
                  pinned={row.pinned}
                />
              </div>
            ) : (
              <LegacyGroupChatRow
                active={active === row.name}
                group={row.name}
                key={row.key}
                label={t.sidebar.row.sessionActions}
                members={row.members}
                onDisband={() => requestDisband({ kind: 'legacy', members: row.members, name: row.name })}
                onOpen={() => openGroupChatForUser(row.name, 'name')}
                onTogglePin={() => toggleLegacyPin(row.name)}
                pinned={row.pinned}
              />
            )
          )}
        </FadeScroll>
      )}
    </section>
  )
}
