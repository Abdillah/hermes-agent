import { type ReactNode, useState } from 'react'

import { isDelegatedSubagent } from '@/app/chat/sidebar/portal/portal-branch-groups'
import { PortalRowMark } from '@/app/chat/sidebar/portal/portal-live-mark'
import { SessionContextMenu } from '@/app/chat/sidebar/session-actions-menu'
import { sessionRowDetails } from '@/app/chat/sidebar/session-row-details'
import { sessionRowKey } from '@/app/chat/sidebar/simplified-session-identity'
import { type SimplifiedAgent, useSimplifiedOwner } from '@/app/chat/sidebar/use-simplified-agents'
import { useSimplifiedPinWrites } from '@/app/chat/sidebar/use-simplified-pin-writes'
import { usePageSidebarOpen } from '@/app/overlays/page-sidebar'
import { ActionsContextMenu, renderActionItem } from '@/components/ui/actions-menu'
import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tip } from '@/components/ui/tooltip'
import type { SessionInfo } from '@/hermes'
import { useI18n } from '@/i18n'
import { ChevronDown, Message, MessageSquarePlus, Plus } from '@/lib/icons'
import { qualifiedAgentLabel } from '@/lib/machine-label'
import { useStoreSelector } from '@/lib/use-session-slice'
import { cn } from '@/lib/utils'
import type { GatewayGroupRoom } from '@/plugins/hermes-bots/canonical-group-registry'
import { notifyError } from '@/store/notifications'
import { sessionOwnerRouteFromRow, sessionPinId } from '@/store/session'
import { $sessionDotStateById } from '@/store/session-dot-state'
import { isWorkspaceDraftId } from '@/store/session-tile-identity'
import { $unreadWriteGuard, guardedUnread, markSessionUnread } from '@/store/session-unread-remote'

import { AddMemberDialog, type WorkspacePickerAgent, type WorkspacePickerItem } from './add-member-dialog'
import {
  type WorkspaceAppearancePatch,
  type WorkspaceEntry,
  workspaceMemberKey,
  type WorkspaceWireMember
} from './model'
import { WorkspaceSwitcher } from './switcher'
import { type WorkspacesCopy } from './workspaces-copy'

/** Compact relative time in the Chats rail's style (`5d`, `20h`, `35m`, `now`). */
function compactAgo(epochSeconds: number | null | undefined): string {
  if (!epochSeconds) {
    return ''
  }
  const mins = Math.max(0, Math.floor((Date.now() / 1000 - epochSeconds) / 60))
  if (mins < 1) {
    return 'now'
  }
  if (mins < 60) {
    return `${mins}m`
  }
  const hours = Math.floor(mins / 60)
  if (hours < 24) {
    return `${hours}h`
  }
  return `${Math.floor(hours / 24)}d`
}

const FOCUS_RING =
  'focus-visible:[outline:var(--portal-focus-ring-width)_solid_var(--portal-focus-ring-color)] focus-visible:outline-offset-[var(--portal-focus-ring-offset)]'

const SECTION_ACTION_CLASS = cn(
  'size-6 shrink-0 rounded-[var(--portal-radius-control)] text-(--portal-sidebar-label) hover:bg-(--portal-sidebar-hover) hover:text-(--ui-text-primary)',
  FOCUS_RING
)

interface WorkspacesSidebarProps {
  agentLabel: (member: WorkspaceWireMember) => string
  agents: readonly SimplifiedAgent[]
  chatAgent: (row: SessionInfo) => WorkspacePickerAgent
  copy: WorkspacesCopy
  entries: readonly WorkspaceEntry[]
  errors: readonly string[]
  loading: boolean
  notice: string | null
  onAddChat: (entry: WorkspaceEntry, row: SessionInfo) => void
  onAddRoom: (entry: WorkspaceEntry, room: GatewayGroupRoom) => void
  /** Chats' session verbs, forwarded from the wiring so member rows carry the same menu. */
  onArchiveSession?: (sessionId: string, row?: SessionInfo) => void
  onBranchSession?: (sessionId: string, profile?: string, row?: SessionInfo) => void
  onDeleteSession?: (sessionId: string, row?: SessionInfo) => void
  onNew: () => void
  onNewChat: (entry: WorkspaceEntry, agent: SimplifiedAgent) => void
  onNewGroupChat: (entry: WorkspaceEntry) => void
  onRemoveChat: (entry: WorkspaceEntry, member: WorkspaceWireMember) => void
  onRetrySessions?: () => void | Promise<void>
  onWorkspaceAppearance: (entry: WorkspaceEntry, patch: WorkspaceAppearancePatch) => void | Promise<void>
  onRemoveRoom: (entry: WorkspaceEntry, member: WorkspaceWireMember) => void
  onSelectChat: (entry: WorkspaceEntry, member: WorkspaceWireMember, row: SessionInfo) => void
  onSelectRoom: (entry: WorkspaceEntry, member: WorkspaceWireMember, room: GatewayGroupRoom) => void
  onSelectWorkspace: (entry: WorkspaceEntry) => void
  resolveChat: (member: WorkspaceWireMember) => SessionInfo | undefined
  resolveRoom: (member: WorkspaceWireMember) => GatewayGroupRoom | undefined
  roomAgents: (room: GatewayGroupRoom) => readonly WorkspacePickerAgent[]
  rooms: readonly GatewayGroupRoom[]
  selectedEntry: WorkspaceEntry | null
  selectedMemberKey: string | null
  sessions: readonly SessionInfo[]
}

/** Chats' session-row verbs, wired for one Workspaces member row. */
interface WorkspaceSessionMenu {
  pinned: (row: SessionInfo) => boolean
  setPinned: (row: SessionInfo, value: boolean) => void
  setUnread: (row: SessionInfo, value: boolean) => void
  onArchive?: (row: SessionInfo) => void
  onBranch?: (row: SessionInfo) => void
  onDelete?: (row: SessionInfo) => void
}

/** The Chats sidebar shell (portal-sidebar): wordmark header over a scrolling column. The outer
 *  `page-sidebar-panel` keeps the page's docked/sheet mechanics; everything inside is Tailwind and
 *  the same tokenized geometry as Chats. */
export function WorkspacesSidebar(props: WorkspacesSidebarProps) {
  const { copy } = props
  const open = usePageSidebarOpen()
  const { t } = useI18n()
  const owner = useSimplifiedOwner()
  const pinWrites = useSimplifiedPinWrites(owner, props.onRetrySessions ?? (() => undefined))
  const sessionMenu: WorkspaceSessionMenu = {
    pinned: row => pinWrites.value(row) ?? row.pinned === true,
    setPinned: (row, value) => {
      void pinWrites.setPinned(row, value).catch(error => notifyError(error, t.errors.genericFailure))
    },
    setUnread: (row, value) => {
      void markSessionUnread(row, value).then(() => props.onRetrySessions?.())
    },
    onArchive: props.onArchiveSession ? row => props.onArchiveSession!(row.id, row) : undefined,
    onBranch: props.onBranchSession ? row => props.onBranchSession!(row.id, row.profile, row) : undefined,
    onDelete: props.onDeleteSession ? row => props.onDeleteSession!(row.id, row) : undefined
  }

  if (!open) {
    return null
  }

  return (
    <aside
      aria-label={copy.title}
      className="page-sidebar-panel portal-sidebar workspaces-sidebar gap-0! p-0! max-[1023.98px]:pb-6! max-[1023.98px]:pt-[calc(var(--titlebar-band-height)_+_1.4375rem)]!"
      data-page-panel=""
    >
      <div className="flex min-h-0 flex-1 flex-col gap-[var(--portal-sidebar-actions-gap)] overflow-hidden px-[var(--portal-sidebar-gutter)] text-[length:var(--portal-type-ui-size)] leading-[1.4] text-(--ui-text-primary)">
        <div
          className="flex shrink-0 items-start justify-between gap-[var(--portal-sidebar-action-gap)] -mx-[var(--portal-sidebar-gutter)] px-[var(--portal-sidebar-head-start)] pe-[var(--portal-sidebar-head-end)] pb-[calc(var(--portal-sidebar-head-bottom)_-_var(--portal-sidebar-actions-gap))] pt-[var(--portal-sidebar-head-top)] min-[640px]:[-webkit-app-region:drag] min-[640px]:select-none"
          data-window-drag=""
        >
          <div className="flex min-w-0 flex-col gap-[var(--portal-sidebar-wordmark-gap)]">
            <span className="overflow-hidden text-ellipsis whitespace-nowrap [font-family:var(--portal-font-display)] text-[length:var(--portal-sidebar-wordmark-size)] [font-weight:var(--portal-weight-display)] leading-[var(--portal-sidebar-wordmark-line)] tracking-[var(--portal-sidebar-wordmark-tracking)] text-(--ui-text-primary)">
              {copy.title}
            </span>
          </div>
        </div>

        <div className="scrollbar-fade flex min-h-0 flex-1 flex-col gap-[var(--portal-sidebar-actions-gap)] overflow-x-hidden overflow-y-auto">
          <WorkspaceSwitcher
            copy={copy}
            entries={props.entries}
            loading={props.loading}
            onAppearance={props.onWorkspaceAppearance}
            onNew={props.onNew}
            onSelect={props.onSelectWorkspace}
            selected={props.selectedEntry}
          />

          {props.errors.length > 0 && (
            <div
              className="flex flex-col gap-1 px-[var(--portal-sidebar-bleed)] text-[length:var(--portal-type-ui-size)] text-(--portal-text-danger)"
              role="alert"
            >
              {props.errors.map(error => (
                <p className="m-0" key={error}>
                  {error}
                </p>
              ))}
            </div>
          )}
          {props.notice && (
            <p className="m-0 px-[var(--portal-sidebar-bleed)] text-[length:var(--portal-type-ui-size)] text-(--portal-text-tertiary)">
              {props.notice} — {copy.takeoverDeferred}
            </p>
          )}

          {props.selectedEntry ? (
            <WorkspaceMembers
              agentLabel={props.agentLabel}
              agents={props.agents}
              chatAgent={props.chatAgent}
              copy={copy}
              entry={props.selectedEntry}
              key={props.selectedEntry.key}
              onAddChat={row => props.onAddChat(props.selectedEntry!, row)}
              onAddRoom={room => props.onAddRoom(props.selectedEntry!, room)}
              onNewChat={agent => props.onNewChat(props.selectedEntry!, agent)}
              onNewGroupChat={() => props.onNewGroupChat(props.selectedEntry!)}
              onRemoveChat={member => props.onRemoveChat(props.selectedEntry!, member)}
              onRemoveRoom={member => props.onRemoveRoom(props.selectedEntry!, member)}
              onSelectChat={(member, row) => props.onSelectChat(props.selectedEntry!, member, row)}
              onSelectRoom={(member, room) => props.onSelectRoom(props.selectedEntry!, member, room)}
              resolveChat={props.resolveChat}
              resolveRoom={props.resolveRoom}
              roomAgents={props.roomAgents}
              rooms={props.rooms}
              selectedMemberKey={props.selectedMemberKey}
              sessionMenu={sessionMenu}
              sessions={props.sessions}
            />
          ) : (
            props.loading && (
              <p className="m-0 px-[var(--portal-sidebar-bleed)] text-[length:var(--portal-type-ui-size)] text-(--portal-text-tertiary)">
                …
              </p>
            )
          )}
        </div>
      </div>
    </aside>
  )
}

function WorkspaceSectionHeader(props: {
  action: ReactNode
  count: number
  label: string
  onToggle: () => void
  open: boolean
}) {
  return (
    <div className="flex shrink-0 items-center gap-1 pe-1 pb-[var(--portal-sidebar-label-bottom)] ps-[var(--portal-sidebar-bleed)] pt-[var(--portal-sidebar-label-top)]">
      <button
        aria-expanded={props.open}
        className={cn(
          'flex min-h-[var(--portal-sidebar-label-line)] min-w-0 flex-1 items-center gap-1 rounded-[var(--portal-radius-control)] text-(--portal-sidebar-label) hover:text-(--ui-text-secondary)',
          FOCUS_RING
        )}
        onClick={props.onToggle}
        type="button"
      >
        <span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap [font-family:var(--portal-sidebar-label-font)] text-[length:var(--portal-sidebar-label-size)] font-normal leading-[var(--portal-sidebar-label-line)]">
          {props.label}
        </span>
        {props.count > 0 && (
          <span
            aria-hidden
            className="min-w-[1.4375rem] rounded-[var(--portal-sidebar-count-radius)] bg-(--portal-sidebar-count-fill) px-2 py-[0.1875rem] text-center text-[length:var(--portal-sidebar-caption)] leading-[1.2] font-semibold tabular-nums text-(--portal-text-brand)"
          >
            {props.count}
          </span>
        )}
        <ChevronDown
          aria-hidden
          className={cn(
            'size-[var(--portal-sidebar-label-glyph)] shrink-0 transition-transform',
            !props.open && '-rotate-90 rtl:rotate-90'
          )}
        />
      </button>
      {props.action}
    </div>
  )
}

function SectionActionButton(props: { children: ReactNode; disabled?: boolean; label: string; onClick?: () => void }) {
  return (
    <Tip label={props.label}>
      <Button
        aria-label={props.label}
        className={SECTION_ACTION_CLASS}
        disabled={props.disabled}
        onClick={props.onClick}
        size="icon-xs"
        type="button"
        variant="ghost"
      >
        {props.children}
      </Button>
    </Tip>
  )
}

function NewChatAction(props: {
  agents: readonly SimplifiedAgent[]
  label: string
  onNewChat: (agent: SimplifiedAgent) => void
}) {
  const [open, setOpen] = useState(false)

  if (props.agents.length === 0) {
    return (
      <SectionActionButton disabled label={props.label}>
        <Message aria-hidden />
      </SectionActionButton>
    )
  }

  if (props.agents.length === 1) {
    return (
      <SectionActionButton label={props.label} onClick={() => props.onNewChat(props.agents[0]!)}>
        <Message aria-hidden />
      </SectionActionButton>
    )
  }

  return (
    <DropdownMenu onOpenChange={setOpen} open={open}>
      <Tip className={open ? 'hidden' : undefined} label={props.label}>
        <DropdownMenuTrigger asChild>
          <Button
            aria-label={props.label}
            className={SECTION_ACTION_CLASS}
            size="icon-xs"
            type="button"
            variant="ghost"
          >
            <Message aria-hidden />
          </Button>
        </DropdownMenuTrigger>
      </Tip>
      <DropdownMenuContent align="end" className="min-w-[13rem]">
        <DropdownMenuLabel>{props.label}</DropdownMenuLabel>
        {props.agents.map(agent => {
          const name = qualifiedAgentLabel(agent.label, agent.gateway)

          return (
            <DropdownMenuItem aria-label={name} key={agent.id} onSelect={() => props.onNewChat(agent)} textValue={name}>
              <span className="flex min-w-0 items-center gap-2">
                <Message aria-hidden className="size-3.5 shrink-0 text-(--ui-text-tertiary)" />
                <span className="min-w-0 truncate">{agent.label}</span>
                <span className="ms-auto shrink-0 text-[length:var(--portal-type-micro-size)] text-(--ui-text-tertiary)">
                  {agent.gateway}
                </span>
              </span>
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

interface WorkspaceMembersProps {
  agentLabel: (member: WorkspaceWireMember) => string
  agents: readonly SimplifiedAgent[]
  chatAgent: (row: SessionInfo) => WorkspacePickerAgent
  copy: WorkspacesCopy
  entry: WorkspaceEntry
  onAddChat: (row: SessionInfo) => void
  onAddRoom: (room: GatewayGroupRoom) => void
  onNewChat: (agent: SimplifiedAgent) => void
  onNewGroupChat: () => void
  onRemoveChat: (member: WorkspaceWireMember) => void
  onRemoveRoom: (member: WorkspaceWireMember) => void
  onSelectChat: (member: WorkspaceWireMember, row: SessionInfo) => void
  onSelectRoom: (member: WorkspaceWireMember, room: GatewayGroupRoom) => void
  resolveChat: (member: WorkspaceWireMember) => SessionInfo | undefined
  resolveRoom: (member: WorkspaceWireMember) => GatewayGroupRoom | undefined
  roomAgents: (room: GatewayGroupRoom) => readonly WorkspacePickerAgent[]
  rooms: readonly GatewayGroupRoom[]
  selectedMemberKey: string | null
  sessionMenu: WorkspaceSessionMenu
  sessions: readonly SessionInfo[]
}

function chatPickerId(row: SessionInfo): string {
  return `${row.connection_id ?? ''}:${row.profile ?? ''}:${row.id}`
}

/** Chats' quiet second line: first message when it says more than the title, else branch · model ·
 *  message/tool counts (sessionRowSubtitle in simplified-session-list). */
function chatRowSubtitle(row: SessionInfo, title: string, t: ReturnType<typeof useI18n>['t']): string | null {
  const preview = row.preview?.replace(/\s+/g, ' ').trim()
  const displayTitle = title.replace(/\s+/g, ' ').trim()

  if (preview && preview !== displayTitle) {
    return preview
  }

  const { metadata } = sessionRowDetails(row, {
    messageCount: t.sidebar.messageCount,
    toolCallCount: t.sidebar.toolCallCount
  })

  return metadata || null
}

/** A row without stored-session verbs (ghost, draft, room): only Remove, in the right-click
 *  menu that replaces the old inline remove button. */
function RemoveOnlyContextMenu({
  children,
  label,
  menuLabel,
  onRemove
}: {
  children: ReactNode
  label: string
  menuLabel: string
  onRemove: () => void
}) {
  return (
    <ActionsContextMenu
      ariaLabel={menuLabel}
      items={kit =>
        renderActionItem(kit, {
          icon: 'close',
          label,
          onSelect: () => onRemove()
        })
      }
    >
      {children}
    </ActionsContextMenu>
  )
}

/** A workspace chat row wears the same markup as Chats' sidebar session rows so its color, type,
 *  fill, focus and live-status glyph stay identical. A stored session gets Chats' own context
 *  menu with Remove from workspace appended; a draft/ghost row only offers Remove. */
function WorkspaceChatRow({
  menuLabel,
  member,
  onRemove,
  onSelect,
  removeLabel,
  row,
  selected,
  sessionMenu,
  subtitle,
  title
}: {
  menuLabel: string
  member: WorkspaceWireMember
  onRemove: (member: WorkspaceWireMember) => void
  onSelect: (member: WorkspaceWireMember, row: SessionInfo) => void
  removeLabel: string
  row: SessionInfo
  selected: boolean
  sessionMenu: WorkspaceSessionMenu
  subtitle: null | string
  title: string
}) {
  const dotState = useStoreSelector($sessionDotStateById, states =>
    row.provisional ? 'idle' : (states[row.id] ?? (row.unread ? 'unread' : 'idle'))
  )
  const unread = useStoreSelector($unreadWriteGuard, guard => guardedUnread(row, guard.get(row.id)))
  const lastActive = row.last_active || row.started_at
  const age = compactAgo(lastActive)
  const stamp = lastActive > 0 ? new Date(lastActive * 1000) : null
  const pinned = sessionMenu.pinned(row)

  const item = (
    <div className="portal-session-item" data-session-key={sessionRowKey(row)}>
      <div
        aria-current={selected ? 'page' : undefined}
        className="portal-session-row"
        data-preview={subtitle ? 'true' : undefined}
        onClick={() => onSelect(member, row)}
      >
        <PortalRowMark slot="session-status" state={dotState} />
        <button
          aria-current={selected ? 'page' : undefined}
          aria-label={title}
          className="portal-session-open"
          type="button"
        >
          <span className="portal-session-text" data-slot="session-text">
            <span className="portal-session-title" data-slot="session-title">
              {title}
            </span>
            {subtitle && (
              <span className="portal-session-preview" data-slot="session-preview" title={subtitle}>
                {subtitle}
              </span>
            )}
          </span>
        </button>
        <span className="portal-session-meta" data-slot="session-meta">
          {stamp && age && (
            <time dateTime={stamp.toISOString()} title={stamp.toLocaleString()}>
              {age}
            </time>
          )}
        </span>
      </div>
    </div>
  )

  if (isWorkspaceDraftId(row.id)) {
    return (
      <RemoveOnlyContextMenu label={removeLabel} menuLabel={menuLabel} onRemove={() => onRemove(member)}>
        {item}
      </RemoveOnlyContextMenu>
    )
  }

  return (
    <SessionContextMenu
      archived={Boolean(row.archived)}
      extraItems={kit => (
        <>
          <kit.Separator />
          {renderActionItem(kit, {
            icon: 'close',
            label: removeLabel,
            onSelect: () => onRemove(member)
          })}
        </>
      )}
      onArchive={sessionMenu.onArchive ? () => sessionMenu.onArchive!(row) : undefined}
      onBranch={sessionMenu.onBranch ? () => sessionMenu.onBranch!(row) : undefined}
      onDelete={sessionMenu.onDelete ? () => sessionMenu.onDelete!(row) : undefined}
      onPin={() => sessionMenu.setPinned(row, !pinned)}
      onToggleUnread={() => sessionMenu.setUnread(row, !unread)}
      ownerRoute={sessionOwnerRouteFromRow(row)}
      pinned={pinned}
      profile={row.profile}
      sessionId={row.id}
      title={title}
      unread={unread}
    >
      {item}
    </SessionContextMenu>
  )
}

function WorkspaceMembers(props: WorkspaceMembersProps) {
  const { copy, entry } = props
  const { t } = useI18n()
  const { workspace: ws } = entry
  const [chatsOpen, setChatsOpen] = useState(true)
  const [roomsOpen, setRoomsOpen] = useState(true)
  const [addMode, setAddMode] = useState<'chat' | 'room' | null>(null)

  const chatMembers = ws.members.filter(member => member.kind === 'chat')
  const roomMembers = ws.members.filter(member => member.kind === 'room')
  const memberChatRoots = new Set(chatMembers.map(member => member.resource_id))
  const memberRoomIds = new Set(roomMembers.map(member => member.resource_id))
  const addableChats = props.sessions.filter(
    row =>
      (row.message_count ?? 0) > 0 &&
      !row.hidden &&
      !row.archived &&
      !isDelegatedSubagent(row) &&
      !memberChatRoots.has(sessionPinId(row))
  )
  const addableRooms = props.rooms.filter(room => !memberRoomIds.has(room.room.room_id))
  const chatPickerItems: WorkspacePickerItem[] = addableChats.map(row => ({
    agent: props.chatAgent(row),
    id: chatPickerId(row),
    label: row.title || row.preview || row.id
  }))
  const roomPickerItems: WorkspacePickerItem[] = addableRooms.flatMap(room =>
    props.roomAgents(room).map(agent => ({ agent, id: room.key, label: room.name }))
  )

  const chatsByAgent = new Map<string, WorkspaceWireMember[]>()
  for (const member of chatMembers) {
    const label = props.agentLabel(member)
    const group = chatsByAgent.get(label) ?? []
    group.push(member)
    chatsByAgent.set(label, group)
  }

  return (
    <div className="flex min-w-0 flex-col gap-[var(--portal-sidebar-section-gap)]" data-slot="workspaces-members">
      <section className="flex min-h-0 min-w-0 flex-col">
        <WorkspaceSectionHeader
          action={
            <div className="flex shrink-0 items-center gap-0.5">
              <SectionActionButton label={copy.addChat} onClick={() => setAddMode('chat')}>
                <Plus aria-hidden />
              </SectionActionButton>
              <NewChatAction agents={props.agents} label={copy.newChat} onNewChat={props.onNewChat} />
            </div>
          }
          count={chatMembers.length}
          label={copy.chats}
          onToggle={() => setChatsOpen(value => !value)}
          open={chatsOpen}
        />
        {chatsOpen && (
          <>
            {chatMembers.length === 0 ? (
              <p className="m-0 px-[var(--portal-sidebar-bleed)] text-[length:var(--portal-type-ui-size)] text-(--portal-text-tertiary)">
                {copy.noMembers}
              </p>
            ) : (
              <div className="flex min-w-0 flex-col gap-3">
                {[...chatsByAgent.entries()].map(([label, members]) => (
                  <div className="flex min-w-0 flex-col" key={label}>
                    <div className="flex items-center gap-2 px-[var(--portal-sidebar-bleed)] py-1 text-[length:var(--portal-sidebar-caption)] font-medium text-(--portal-sidebar-meta)">
                      <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-(--portal-surface-control) text-[length:var(--portal-type-micro-size)] font-semibold text-(--portal-text-secondary)">
                        {label.slice(0, 1).toUpperCase()}
                      </span>
                      <span className="min-w-0 truncate">{label}</span>
                      <span className="ms-auto tabular-nums">{members.length}</span>
                    </div>
                    <div className="portal-agent-sessions">
                      <div className="portal-session-list">
                        {members.map(member => {
                          const memberKey = workspaceMemberKey(member)
                          const row = props.resolveChat(member)
                          if (!row) {
                            return (
                              <RemoveOnlyContextMenu
                                key={memberKey}
                                label={copy.remove}
                                menuLabel={copy.actions}
                                onRemove={() => props.onRemoveChat(member)}
                              >
                                <div className="portal-session-item" data-session-key={memberKey}>
                                  <div className="portal-session-row workspaces-session-ghost">
                                    <span className="portal-session-text">
                                      <span className="portal-session-title workspaces-row-id">{member.resource_id}</span>
                                    </span>
                                  </div>
                                </div>
                              </RemoveOnlyContextMenu>
                            )
                          }
                          const title = row.title || row.preview || t.sidebar.row.untitledPlaceholder
                          const subtitle = chatRowSubtitle(row, title, t)
                          return (
                            <WorkspaceChatRow
                              key={memberKey}
                              member={member}
                              menuLabel={copy.actions}
                              onRemove={props.onRemoveChat}
                              onSelect={props.onSelectChat}
                              removeLabel={copy.remove}
                              row={row}
                              selected={props.selectedMemberKey === memberKey}
                              sessionMenu={props.sessionMenu}
                              subtitle={subtitle}
                              title={title}
                            />
                          )
                        })}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {addMode === 'chat' && chatPickerItems.length > 0 && (
              <AddMemberDialog
                addLabel={copy.add}
                agentFieldLabel={copy.agentField}
                cancelLabel={copy.cancel}
                itemFieldLabel={copy.chatField}
                items={chatPickerItems}
                onAdd={id => {
                  const row = addableChats.find(candidate => chatPickerId(candidate) === id)
                  if (row) {
                    props.onAddChat(row)
                  }
                }}
                onClose={() => setAddMode(null)}
                title={copy.addChat}
              />
            )}
          </>
        )}
      </section>

      <section className="flex min-h-0 min-w-0 flex-col">
        <WorkspaceSectionHeader
          action={
            <div className="flex shrink-0 items-center gap-0.5">
              <SectionActionButton label={copy.addRoom} onClick={() => setAddMode('room')}>
                <Plus aria-hidden />
              </SectionActionButton>
              <SectionActionButton label={copy.newGroupChat} onClick={props.onNewGroupChat}>
                <MessageSquarePlus aria-hidden />
              </SectionActionButton>
            </div>
          }
          count={roomMembers.length}
          label={copy.rooms}
          onToggle={() => setRoomsOpen(value => !value)}
          open={roomsOpen}
        />
        {roomsOpen && (
          <>
            {roomMembers.length === 0 ? (
              <p className="m-0 px-[var(--portal-sidebar-bleed)] text-[length:var(--portal-type-ui-size)] text-(--portal-text-tertiary)">
                {copy.noMembers}
              </p>
            ) : (
              <div className="portal-agent-sessions">
                <div className="portal-session-list">
                  {roomMembers.map(member => {
                    const memberKey = workspaceMemberKey(member)
                    const room = props.resolveRoom(member)
                    const selected = props.selectedMemberKey === memberKey
                    const handles = room?.members
                      .map(entry => entry.display_name || entry.handle || entry.member_id)
                      .filter(Boolean)
                    const subtitle =
                      room && handles && handles.length > 0 ? handles.join(' · ') : props.agentLabel(member)
                    if (!room) {
                      return (
                        <RemoveOnlyContextMenu
                          key={memberKey}
                          label={copy.remove}
                          menuLabel={copy.actions}
                          onRemove={() => props.onRemoveRoom(member)}
                        >
                          <div className="portal-session-item" data-session-key={memberKey}>
                            <div className="portal-session-row workspaces-session-ghost" data-preview="true">
                              <Codicon aria-hidden className="portal-group-icon" name="people" />
                              <span className="portal-session-text">
                                <span className="portal-session-title workspaces-row-id">{member.resource_id}</span>
                                <span className="portal-session-preview">{subtitle}</span>
                              </span>
                            </div>
                          </div>
                        </RemoveOnlyContextMenu>
                      )
                    }
                    const updatedAt = room.updatedAt / 1000
                    const age = compactAgo(updatedAt)
                    const stamp = updatedAt > 0 ? new Date(room.updatedAt) : null

                    return (
                      <RemoveOnlyContextMenu
                        key={memberKey}
                        label={copy.remove}
                        menuLabel={copy.actions}
                        onRemove={() => props.onRemoveRoom(member)}
                      >
                        <div className="portal-session-item" data-session-key={room.key}>
                          <div
                            aria-current={selected ? 'page' : undefined}
                            className="portal-session-row"
                            data-preview="true"
                            onClick={() => props.onSelectRoom(member, room)}
                          >
                            <Codicon aria-hidden className="portal-group-icon" name="people" />
                            <button
                              aria-current={selected ? 'page' : undefined}
                              aria-label={room.name}
                              className="portal-session-open"
                              type="button"
                            >
                              <span className="portal-session-text" data-slot="session-text">
                                <span className="portal-session-title" data-slot="session-title">
                                  {room.name}
                                </span>
                                <span className="portal-session-preview" data-slot="session-preview" title={subtitle}>
                                  {subtitle}
                                </span>
                              </span>
                            </button>
                            <span className="portal-session-meta" data-slot="session-meta">
                              {stamp && age && (
                                <time dateTime={stamp.toISOString()} title={stamp.toLocaleString()}>
                                  {age}
                                </time>
                              )}
                            </span>
                          </div>
                        </div>
                      </RemoveOnlyContextMenu>
                    )
                  })}
                </div>
              </div>
            )}
            {addMode === 'room' && roomPickerItems.length > 0 && (
              <AddMemberDialog
                addLabel={copy.add}
                agentFieldLabel={copy.agentField}
                cancelLabel={copy.cancel}
                itemFieldLabel={copy.roomField}
                items={roomPickerItems}
                onAdd={id => {
                  const room = addableRooms.find(candidate => candidate.key === id)
                  if (room) {
                    props.onAddRoom(room)
                  }
                }}
                onClose={() => setAddMode(null)}
                title={copy.addRoom}
              />
            )}
          </>
        )}
      </section>
    </div>
  )
}
