import { useStore } from '@nanostores/react'
import { useState } from 'react'

import { isDelegatedSubagent } from '@/app/chat/sidebar/portal/portal-branch-groups'
import { sessionRowDetails } from '@/app/chat/sidebar/session-row-details'
import { SimplifiedNewSession } from '@/app/chat/sidebar/simplified-new-session'
import type { SimplifiedAgent } from '@/app/chat/sidebar/use-simplified-agents'
import { PageSidebarPanel } from '@/app/overlays/page-sidebar'
import { $widthClass } from '@/app/redesign/breakpoints'
import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import { Tip } from '@/components/ui/tooltip'
import type { SessionInfo } from '@/hermes'
import { useI18n } from '@/i18n'
import { MessageSquarePlus } from '@/lib/icons'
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

interface WorkspacesSidebarProps {
  agentLabel: (member: WorkspaceWireMember) => string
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

export function WorkspacesSidebar(props: WorkspacesSidebarProps) {
  const { copy } = props
  // Compact windows have no rail column to toggle a panel, so the Workspaces sidebar stays pinned
  // in the page instead of hiding behind a sheet.
  const alwaysOpen = useStore($widthClass) === 'compact'

  return (
    <PageSidebarPanel alwaysOpen={alwaysOpen} title={copy.title}>
      <div className="workspaces-switcher-row">
        <WorkspaceSwitcher
          copy={copy}
          entries={props.entries}
          loading={props.loading}
          onNew={props.onNew}
          onSelect={props.onSelectWorkspace}
          selected={props.selectedEntry}
        />
      </div>

      {props.errors.length > 0 && (
        <div className="workspaces-error" role="alert">
          {props.errors.map(error => (
            <p key={error}>{error}</p>
          ))}
        </div>
      )}
      {props.notice && (
        <p className="workspaces-notice">
          {props.notice} — {copy.takeoverDeferred}
        </p>
      )}

      {props.selectedEntry ? (
        <WorkspaceMembers
          agentLabel={props.agentLabel}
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
        props.loading && <p className="workspaces-status">…</p>
      )}
    </PageSidebarPanel>
  )
}

interface WorkspaceMembersProps {
  agentLabel: (member: WorkspaceWireMember) => string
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

  const removeButton = (onRemove: () => void) => (
    <Button
      aria-label={copy.remove}
      className="workspaces-row-remove"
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
    <div className="workspaces-members">
      <section className="workspaces-section">
        <div className="workspaces-section-head">
          <button className="workspaces-section-toggle" onClick={() => setChatsOpen(value => !value)} type="button">
            <Codicon
              aria-hidden
              className="workspaces-section-chevron"
              name={chatsOpen ? 'chevron-down' : 'chevron-right'}
            />
            <span>{copy.chats}</span>
            <span className="workspaces-count">{chatMembers.length}</span>
          </button>
          <span className="workspaces-section-action">
            <Tip label={copy.addChat}>
              <Button
                aria-label={copy.addChat}
                onClick={() => setAddMode('chat')}
                size="icon-xs"
                type="button"
                variant="ghost"
              >
                <Codicon name="add" />
              </Button>
            </Tip>
          </span>
        </div>
        {chatsOpen && (
          <>
            <div className="workspaces-new-chat">
              <SimplifiedNewSession
                label={copy.newChat}
                onStartAgent={props.onNewChat}
                pickerLabel={copy.agentField}
                sessions={[...props.sessions]}
              />
            </div>
            {chatMembers.length === 0 ? (
              <p className="workspaces-empty-line">{copy.noMembers}</p>
            ) : (
              <div className="workspaces-chat-groups">
                {[...chatsByAgent.entries()].map(([label, members]) => (
                  <div className="workspaces-chat-group" key={label}>
                    <div className="workspaces-chat-agent">
                      <span className="workspaces-avatar">{label.slice(0, 1).toUpperCase()}</span>
                      <span className="workspaces-chat-agent-name">{label}</span>
                      <span className="workspaces-count">{members.length}</span>
                    </div>
                    {members.map(member => {
                      const memberKey = workspaceMemberKey(member)
                      const row = props.resolveChat(member)
                      if (!row) {
                        return (
                          <div className="workspaces-row workspaces-row-ghost" key={memberKey}>
                            <span className="workspaces-row-id">{member.resource_id}</span>
                            {removeButton(() => props.onRemoveChat(member))}
                          </div>
                        )
                      }
                      const title = row.title || row.preview || t.sidebar.row.untitledPlaceholder
                      const subtitle = chatRowSubtitle(row, title, t)
                      return (
                        <div
                          className="workspaces-row group"
                          data-current={props.selectedMemberKey === memberKey ? '' : undefined}
                          data-preview={subtitle ? 'true' : undefined}
                          key={memberKey}
                        >
                          <span
                            className="workspaces-dot"
                            data-tone={row.is_active ? 'active' : row.unread ? 'unread' : undefined}
                          />
                          <button
                            aria-current={props.selectedMemberKey === memberKey ? 'true' : undefined}
                            aria-label={title}
                            className="workspaces-row-title"
                            onClick={() => props.onSelectChat(member, row)}
                            type="button"
                          >
                            <span className="workspaces-row-name">{title}</span>
                            {subtitle && (
                              <span className="workspaces-row-sub" data-slot="workspaces-row-preview" title={subtitle}>
                                {subtitle}
                              </span>
                            )}
                          </button>
                          <span className="workspaces-row-meta">{compactAgo(row.last_active ?? row.started_at)}</span>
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

      <section className="workspaces-section">
        <div className="workspaces-section-head">
          <button className="workspaces-section-toggle" onClick={() => setRoomsOpen(value => !value)} type="button">
            <Codicon
              aria-hidden
              className="workspaces-section-chevron"
              name={roomsOpen ? 'chevron-down' : 'chevron-right'}
            />
            <span>{copy.rooms}</span>
            <span className="workspaces-count">{roomMembers.length}</span>
          </button>
          <span className="workspaces-section-action">
            <Tip label={copy.addRoom}>
              <Button
                aria-label={copy.addRoom}
                onClick={() => setAddMode('room')}
                size="icon-xs"
                type="button"
                variant="ghost"
              >
                <Codicon name="add" />
              </Button>
            </Tip>
          </span>
        </div>
        {roomsOpen && (
          <>
            <Button className="workspaces-new-group" onClick={props.onNewGroupChat} type="button" variant="ghost">
              <MessageSquarePlus aria-hidden />
              <span>{copy.newGroupChat}</span>
            </Button>
            {roomMembers.length === 0 ? (
              <p className="workspaces-empty-line">{copy.noMembers}</p>
            ) : (
              <div className="workspaces-rooms">
                {roomMembers.map(member => {
                  const memberKey = workspaceMemberKey(member)
                  const room = props.resolveRoom(member)
                  const handles = room?.members
                    .map(entry => entry.display_name || entry.handle || entry.member_id)
                    .filter(Boolean)
                  return (
                    <div
                      className={room ? 'workspaces-row group' : 'workspaces-row workspaces-row-ghost'}
                      data-current={props.selectedMemberKey === memberKey ? '' : undefined}
                      key={memberKey}
                    >
                      <span className="workspaces-room-icon">
                        <Codicon name="people" />
                      </span>
                      <span className="workspaces-room-copy">
                        {room ? (
                          <button
                            aria-current={props.selectedMemberKey === memberKey ? 'true' : undefined}
                            aria-label={room.name}
                            className="workspaces-row-title"
                            onClick={() => props.onSelectRoom(member, room)}
                            type="button"
                          >
                            <span className="workspaces-row-name">{room.name}</span>
                          </button>
                        ) : (
                          <span className="workspaces-row-id">{member.resource_id}</span>
                        )}
                        <span className="workspaces-row-sub">
                          {room && handles && handles.length > 0 ? handles.join(' · ') : props.agentLabel(member)}
                        </span>
                      </span>
                      <span className="workspaces-row-meta">{room ? compactAgo(room.updatedAt / 1000) : ''}</span>
                      {removeButton(() => props.onRemoveRoom(member))}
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
