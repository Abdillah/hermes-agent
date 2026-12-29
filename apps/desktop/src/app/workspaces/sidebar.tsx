import { type ReactNode, useState } from 'react'

import { isDelegatedSubagent } from '@/app/chat/sidebar/portal/portal-branch-groups'
import { sessionRowDetails } from '@/app/chat/sidebar/session-row-details'
import type { SimplifiedAgent } from '@/app/chat/sidebar/use-simplified-agents'
import { usePageSidebarOpen } from '@/app/overlays/page-sidebar'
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
import { cn } from '@/lib/utils'
import type { GatewayGroupRoom } from '@/plugins/hermes-bots/canonical-group-registry'
import { sessionPinId } from '@/store/session'

import { AddMemberDialog, type WorkspacePickerAgent, type WorkspacePickerItem } from './add-member-dialog'
import { type WorkspaceEntry, workspaceMemberKey, type WorkspaceWireMember } from './model'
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
  onNew: () => void
  onNewChat: (entry: WorkspaceEntry, agent: SimplifiedAgent) => void
  onNewGroupChat: (entry: WorkspaceEntry) => void
  onRemoveChat: (entry: WorkspaceEntry, member: WorkspaceWireMember) => void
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

/** The Chats sidebar shell (portal-sidebar): wordmark header over a scrolling column. The outer
 *  `page-sidebar-panel` keeps the page's docked/sheet mechanics; everything inside is Tailwind and
 *  the same tokenized geometry as Chats. */
export function WorkspacesSidebar(props: WorkspacesSidebarProps) {
  const { copy } = props
  const open = usePageSidebarOpen()

  if (!open) {
    return null
  }

  return (
    <aside
      aria-label={copy.title}
      className="page-sidebar-panel gap-0! p-0! max-[1023.98px]:pb-6! max-[1023.98px]:pt-[calc(var(--titlebar-band-height)_+_1.4375rem)]!"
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
        <ChevronDown
          aria-hidden
          className={cn(
            'size-[var(--portal-sidebar-label-glyph)] shrink-0 transition-transform',
            !props.open && '-rotate-90 rtl:rotate-90'
          )}
        />
        {props.count > 0 && (
          <span
            aria-hidden
            className="ms-auto min-w-[1.4375rem] rounded-[var(--portal-sidebar-count-radius)] bg-(--portal-sidebar-count-fill) px-2 py-[0.1875rem] text-center text-[length:var(--portal-sidebar-caption)] leading-[1.2] font-semibold tabular-nums text-(--portal-text-brand)"
          >
            {props.count}
          </span>
        )}
      </button>
      {props.action}
    </div>
  )
}

function SectionActionButton(props: {
  children: ReactNode
  disabled?: boolean
  label: string
  onClick?: () => void
}) {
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
          <Button aria-label={props.label} className={SECTION_ACTION_CLASS} size="icon-xs" type="button" variant="ghost">
            <Message aria-hidden />
          </Button>
        </DropdownMenuTrigger>
      </Tip>
      <DropdownMenuContent align="end" className="min-w-[13rem]">
        <DropdownMenuLabel>{props.label}</DropdownMenuLabel>
        {props.agents.map(agent => {
          const name = qualifiedAgentLabel(agent.label, agent.gateway)

          return (
            <DropdownMenuItem
              aria-label={name}
              key={agent.id}
              onSelect={() => props.onNewChat(agent)}
              textValue={name}
            >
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
  sessions: readonly SessionInfo[]
}

function chatPickerId(row: SessionInfo): string {
  return `${row.connection_id ?? ''}:${row.profile ?? ''}:${row.id}`
}

/** Chats' quiet second line: first message when it says more than the title, else branch · model ·
 *  message/tool counts (sessionRowSubtitle in simplified-session-list). */
function chatRowSubtitle(
  row: SessionInfo,
  title: string,
  t: ReturnType<typeof useI18n>['t']
): string | null {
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

  const removeButton = (onRemove: () => void, alwaysVisible = false) => (
    <Button
      aria-label={copy.remove}
      className={cn(
        'absolute end-1.5 top-1/2 size-7 -translate-y-1/2 rounded-[var(--portal-radius-control)] text-(--portal-text-tertiary) hover:bg-(--portal-sidebar-press) hover:text-(--ui-text-primary)',
        alwaysVisible
          ? 'opacity-70 hover:opacity-100'
          : 'opacity-0 transition-opacity group-hover/ws-row:opacity-100 group-focus-within/ws-row:opacity-100 focus-visible:opacity-100 [@media(hover:none),(pointer:coarse)]:opacity-100',
        FOCUS_RING
      )}
      onClick={event => {
        event.stopPropagation()
        onRemove()
      }}
      size="icon-xs"
      type="button"
      variant="ghost"
    >
      <Codicon name="close" />
    </Button>
  )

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
                    {members.map(member => {
                      const memberKey = workspaceMemberKey(member)
                      const row = props.resolveChat(member)
                      const selected = props.selectedMemberKey === memberKey
                      if (!row) {
                        return (
                          <div
                            className="group/ws-row relative flex min-h-[var(--portal-sidebar-chat-row)] min-w-0 items-center gap-[var(--portal-sidebar-chat-dot-gap)] rounded-[var(--portal-sidebar-chat-radius)] border border-dashed border-(--portal-stroke-hairline) ps-[var(--portal-sidebar-chat-start)] pe-10 text-(--portal-text-tertiary)"
                            key={memberKey}
                          >
                            <span className="min-w-0 flex-1 truncate [font-family:var(--portal-font-signal)] text-[length:var(--portal-type-meta-size)]">
                              {member.resource_id}
                            </span>
                            {removeButton(() => props.onRemoveChat(member), true)}
                          </div>
                        )
                      }
                      const title = row.title || row.preview || t.sidebar.row.untitledPlaceholder
                      const subtitle = chatRowSubtitle(row, title, t)
                      return (
                        <div
                          className={cn(
                            'group/ws-row relative isolate flex min-w-0 items-center gap-[var(--portal-sidebar-chat-dot-gap)] rounded-[var(--portal-sidebar-chat-radius)] ps-[var(--portal-sidebar-chat-start)] pe-[var(--portal-sidebar-chat-end)] leading-[var(--portal-sidebar-row-line)] [@media(hover:none),(pointer:coarse)]:pe-10',
                            subtitle
                              ? 'min-h-[calc(var(--portal-sidebar-chat-row)_+_0.375rem)]'
                              : 'min-h-[var(--portal-sidebar-chat-row)]',
                            selected
                              ? 'text-(--portal-sidebar-row-selected-ink)'
                              : 'text-(--portal-sidebar-chat-ink) hover:text-(--portal-sidebar-row-selected-ink)'
                          )}
                          data-current={selected ? '' : undefined}
                          data-preview={subtitle ? 'true' : undefined}
                          key={memberKey}
                        >
                          <span
                            aria-hidden
                            className={cn(
                              'pointer-events-none absolute inset-x-0 inset-y-[calc(var(--portal-sidebar-chat-fill-gap)_/_2)] -z-10 rounded-[inherit]',
                              selected
                                ? 'bg-(--portal-sidebar-row-selected) shadow-[var(--portal-sidebar-row-selected-shadow)]'
                                : 'bg-(--portal-sidebar-hover) opacity-0 transition-opacity duration-200 group-hover/ws-row:opacity-100 group-focus-within/ws-row:opacity-100'
                            )}
                          />
                          <span
                            aria-hidden
                            className={cn(
                              'size-[var(--portal-sidebar-dot)] shrink-0 rounded-full',
                              row.is_active
                                ? 'bg-(--portal-status-online)'
                                : row.unread
                                  ? 'bg-(--portal-status-pending)'
                                  : 'bg-(--portal-sidebar-dot-ink)'
                            )}
                          />
                          <button
                            aria-current={selected ? 'page' : undefined}
                            aria-label={title}
                            className={cn(
                              'flex min-w-0 flex-1 flex-col items-stretch justify-center gap-px overflow-hidden text-start',
                              FOCUS_RING
                            )}
                            onClick={() => props.onSelectChat(member, row)}
                            type="button"
                          >
                            <span
                              className={cn(
                                'truncate [font-family:var(--portal-font-body)] text-[length:var(--portal-type-ui-size)] leading-[var(--portal-sidebar-row-line)]',
                                selected ? 'font-semibold' : 'font-medium'
                              )}
                            >
                              {title}
                            </span>
                            {subtitle && (
                              <span
                                className="block min-w-0 truncate [font-family:var(--portal-font-body)] text-[length:var(--portal-sidebar-caption)] leading-[1.25] tracking-[var(--portal-tracking-ui)] text-(--portal-sidebar-meta)"
                                data-slot="workspaces-row-preview"
                                title={subtitle}
                              >
                                {subtitle}
                              </span>
                            )}
                          </button>
                          <span className="shrink-0 [font-family:var(--portal-font-body)] text-[length:var(--portal-sidebar-caption)] leading-[var(--portal-sidebar-label-line)] tabular-nums text-(--portal-sidebar-meta) transition-opacity group-hover/ws-row:opacity-0 group-focus-within/ws-row:opacity-0">
                            {compactAgo(row.last_active ?? row.started_at)}
                          </span>
                          {removeButton(() => props.onRemoveChat(member))}
                        </div>
                      )
                    })}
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
              <div className="flex min-w-0 flex-col">
                {roomMembers.map(member => {
                  const memberKey = workspaceMemberKey(member)
                  const room = props.resolveRoom(member)
                  const selected = props.selectedMemberKey === memberKey
                  const handles = room?.members
                    .map(entry => entry.display_name || entry.handle || entry.member_id)
                    .filter(Boolean)
                  const subtitle =
                    room && handles && handles.length > 0 ? handles.join(' · ') : props.agentLabel(member)
                  return (
                    <div
                      className={cn(
                        'group/ws-row relative isolate flex min-h-[calc(var(--portal-sidebar-chat-row)_+_0.375rem)] min-w-0 items-center gap-[var(--portal-sidebar-chat-dot-gap)] rounded-[var(--portal-sidebar-chat-radius)] ps-[var(--portal-sidebar-chat-start)] pe-[var(--portal-sidebar-chat-end)] leading-[var(--portal-sidebar-row-line)] [@media(hover:none),(pointer:coarse)]:pe-10',
                        room
                          ? cn(
                              selected
                                ? 'text-(--portal-sidebar-row-selected-ink)'
                                : 'text-(--portal-sidebar-chat-ink) hover:text-(--portal-sidebar-row-selected-ink)'
                            )
                          : 'border border-dashed border-(--portal-stroke-hairline) pe-10 text-(--portal-text-tertiary)'
                      )}
                      data-current={selected ? '' : undefined}
                      data-preview="true"
                      key={memberKey}
                    >
                      {room && (
                        <span
                          aria-hidden
                          className={cn(
                            'pointer-events-none absolute inset-x-0 inset-y-[calc(var(--portal-sidebar-chat-fill-gap)_/_2)] -z-10 rounded-[inherit]',
                            selected
                              ? 'bg-(--portal-sidebar-row-selected) shadow-[var(--portal-sidebar-row-selected-shadow)]'
                              : 'bg-(--portal-sidebar-hover) opacity-0 transition-opacity duration-200 group-hover/ws-row:opacity-100 group-focus-within/ws-row:opacity-100'
                          )}
                        />
                      )}
                      <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-[var(--portal-radius-control)] border border-(--portal-stroke-hairline) bg-(--portal-surface-control) text-(--portal-text-secondary)">
                        <Codicon name="people" />
                      </span>
                      {room ? (
                        <button
                          aria-current={selected ? 'page' : undefined}
                          aria-label={room.name}
                          className={cn(
                            'flex min-w-0 flex-1 flex-col items-stretch justify-center gap-px overflow-hidden text-start',
                            FOCUS_RING
                          )}
                          onClick={() => props.onSelectRoom(member, room)}
                          type="button"
                        >
                          <span
                            className={cn(
                              'truncate [font-family:var(--portal-font-body)] text-[length:var(--portal-type-ui-size)] leading-[var(--portal-sidebar-row-line)]',
                              selected ? 'font-semibold' : 'font-medium'
                            )}
                          >
                            {room.name}
                          </span>
                          <span className="block min-w-0 truncate [font-family:var(--portal-font-body)] text-[length:var(--portal-sidebar-caption)] leading-[1.25] tracking-[var(--portal-tracking-ui)] text-(--portal-sidebar-meta)">
                            {subtitle}
                          </span>
                        </button>
                      ) : (
                        <div className="flex min-w-0 flex-1 flex-col justify-center gap-px">
                          <span className="truncate [font-family:var(--portal-font-signal)] text-[length:var(--portal-type-meta-size)] text-(--portal-text-tertiary)">
                            {member.resource_id}
                          </span>
                          <span className="block min-w-0 truncate [font-family:var(--portal-font-body)] text-[length:var(--portal-sidebar-caption)] leading-[1.25] tracking-[var(--portal-tracking-ui)] text-(--portal-sidebar-meta)">
                            {subtitle}
                          </span>
                        </div>
                      )}
                      <span className="shrink-0 [font-family:var(--portal-font-body)] text-[length:var(--portal-sidebar-caption)] leading-[var(--portal-sidebar-label-line)] tabular-nums text-(--portal-sidebar-meta) transition-opacity group-hover/ws-row:opacity-0 group-focus-within/ws-row:opacity-0">
                        {room ? compactAgo(room.updatedAt / 1000) : ''}
                      </span>
                      {removeButton(() => props.onRemoveRoom(member), !room)}
                    </div>
                  )
                })}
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
