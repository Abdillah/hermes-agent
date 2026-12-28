import { useStore } from '@nanostores/react'
import { type ReactElement, useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'

import { AgentOrb } from '@/components/ui/agent-orb'
import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { KbdCombo } from '@/components/ui/kbd'
import { Tip } from '@/components/ui/tooltip'
import type { SessionInfo } from '@/hermes'
import { useResizeObserver } from '@/hooks/use-resize-observer'
import { useI18n } from '@/i18n'
import { ChevronDown, Message as IconMessage } from '@/lib/icons'
import { qualifiedAgentLabel } from '@/lib/machine-label'
import { useStoresSelector } from '@/lib/use-session-slice'
import { $portalChatScope, agentSidebarKey } from '@/store/agent-sidebar-preferences'
import { $defaultProfileRoute } from '@/store/default-profile'
import { recordAction } from '@/store/desktop-metrics'
import { recordIaAction } from '@/store/ia-metrics'
import { $bindings, bindingsFor } from '@/store/keybinds'
import { $portalAgentDrill } from '@/store/portal-agent-drill'
import { machineOrderKey } from '@/store/portal-agent-order'
import { clearPendingPortalProjectNewChat } from '@/store/portal-projects'
import { $activeGatewayProfile, $newChatRoute, $profiles } from '@/store/profile'
import { knownSessionOwner } from '@/store/session'
import { $focusedStoredSessionId } from '@/store/session-focus'
import { noteUserSessionOpen } from '@/store/session-open-intent'
import { $sessionTiles } from '@/store/session-states'
import { claimSimplifiedNewSession } from '@/store/simplified-new-session'

import { agentMachine } from '../../agent-settings/landing'
import { type NewSessionSplitHandler, startNewSessionDrag } from '../new-session-drag'
import { tileOwnerRoute } from '../session-tile-owner'

import {
  ALL_AGENTS_SCOPE,
  type ChatScopeDevice,
  deviceScopeKey,
  deviceScopeMachineKey,
  drillForChatScope,
  focusedChatAgentKey,
  groupAgentsByMachine,
  resolveChatScopeKey
} from './portal/chat-scope'
import { useNewSessionCopy } from './simplified-new-session-copy'
import {
  newSessionSplitTarget,
  rankNewSessionAgents,
  sidebarNewChatOpensNewTab,
  startSimplifiedAgentSession
} from './simplified-new-session-model'
import { CONTEXT_SPLIT_KIT, SplitSubmenu } from './split-submenu'
import { agentKey, type SimplifiedAgent, useSimplifiedAgents } from './use-simplified-agents'

/** Classic's New session split affordances on the row: right-click "Open in split ▸", and a drag onto
 *  a chat zone's strip or edge that creates the chat there. A sub-threshold release stays the row's
 *  click, and an engaged drag suppresses it. */
function NewSessionSplitSource({
  children,
  label,
  onSplit,
  target
}: {
  children: ReactElement
  label: string
  onSplit?: NewSessionSplitHandler
  /** The owner the split chat gets: the agent the row's click would start. */
  target: ReturnType<typeof newSessionSplitTarget>
}) {
  const { t } = useI18n()

  if (!onSplit) {
    return children
  }

  const split: NewSessionSplitHandler = (dir, placement) => onSplit(dir, { ...placement, ...target })

  return (
    <ContextMenu>
      <ContextMenuTrigger
        asChild
        onPointerDown={event =>
          startNewSessionDrag(
            placement => split(placement.dir, { anchor: placement.anchor, before: placement.before }),
            event
          )
        }
      >
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent aria-label={label}>
        <SplitSubmenu kit={CONTEXT_SPLIT_KIT} label={t.sidebar.row.openInSplit} onSplit={dir => split(dir)} />
      </ContextMenuContent>
    </ContextMenu>
  )
}

/** The modifier keys a click carries; the shortcut path has none. */
interface ClickModifiers {
  ctrlKey?: boolean
  metaKey?: boolean
}

export function SimplifiedNewSession({
  devices,
  hidden = false,
  label,
  onStartAgent,
  pickerLabel,
  sessions,
  onFallback,
  onSplit
}: {
  /** Every device the sidebar lists, in its display order; the tree lists each one with its agents
   *  indented underneath. Omitted standalone mounts fall back to the devices the agents live on. */
  devices?: readonly ChatScopeDevice[]
  /** Render nothing while keeping the shortcut claim mounted (e.g. while sidebar search owns the slot). */
  hidden?: boolean
  /** Workspaces mode: launch a new chat through this callback instead of mutating Chats' scope and
   *  starting a draft, and offer only concrete agents (no scope/blank actions). */
  label?: string
  onStartAgent?: (agent: SimplifiedAgent) => void
  pickerLabel?: string
  sessions: SessionInfo[]
  /** The host's own fresh-draft action, run when this row has no agent to start. A host that mounts
   *  the row purely as a picker omits it — the row then declines the shortcut rather than swallowing
   *  it (see `request`). */
  onFallback?: () => void
  /** Create the new chat as a tile instead (the classic row's "Open in split" and drag-to-edge). */
  onSplit?: NewSessionSplitHandler
}) {
  const { t } = useI18n()
  const c = useNewSessionCopy()
  const workspaceMode = Boolean(onStartAgent)
  const buttonLabel = label ?? t.sidebar.nav['new-session']
  const menuLabel = pickerLabel ?? c.chatScope
  const { agents, owner } = useSimplifiedAgents([])
  const profile = useStore($activeGatewayProfile)
  const profiles = useStore($profiles)
  const defaultRoute = useStore($defaultProfileRoute)

  // The viewed agent, not the viewed chat: switching between two chats of one agent leaves the
  // button (and its picker's every agent item) alone.
  const viewedAgent = useStoresSelector([$focusedStoredSessionId, $sessionTiles, $newChatRoute], () => {
    const focusedSessionId = $focusedStoredSessionId.get()
    // A draft on screen is owned by the agent pinned for it, not by the ambient profile.
    const viewedOwner = focusedSessionId
      ? (tileOwnerRoute($sessionTiles.get(), sessions, focusedSessionId) ??
        knownSessionOwner(sessions, focusedSessionId))
      : ($newChatRoute.get() ?? undefined)

    const viewedRoute: null | undefined | { connectionId: null | string; profile: string; targetProfile?: string } =
      typeof viewedOwner === 'string' ? { connectionId: owner, profile: viewedOwner } : viewedOwner

    return agentSidebarKey({
      connectionId: viewedRoute?.connectionId ?? owner,
      profile: viewedRoute?.targetProfile || (viewedRoute?.profile ?? profile)
    })
  })
  const storedScope = useStore($portalChatScope)
  // First-run scope fallback: the focused chat's own agent, or none (All agents) when no chat is focused.
  const focusedKey = useStoresSelector([$focusedStoredSessionId, $sessionTiles], () =>
    focusedChatAgentKey({
      allSessions: sessions,
      focused: $focusedStoredSessionId.get(),
      owner,
      tiles: $sessionTiles.get()
    })
  )
  const bindings = useStore($bindings)
  const shortcut = bindingsFor('session.new', bindings)[0]
  const [open, setOpen] = useState(false)
  const splitButton = useRef<HTMLDivElement>(null)
  const [pickerWidth, setPickerWidth] = useState<number>()

  const measure = useCallback((entries: readonly ResizeObserverEntry[]) => {
    if (entries[0]) {
      setPickerWidth(entries[0].contentRect.width)
    }
  }, [])

  useResizeObserver(measure, splitButton)
  const picked = useRef(false)

  const ranked = rankNewSessionAgents(agents, sessions, owner, viewedAgent)
  const deviceOptions = devices ?? groupAgentsByMachine(ranked).map(({ key, label }) => ({ key, label }))
  const machineGroups = groupAgentsByMachine(ranked, deviceOptions)
  const chatScopeKey = resolveChatScopeKey(storedScope, agents, focusedKey, deviceOptions)
  const scopedDeviceKey = deviceScopeMachineKey(chatScopeKey)
  const scopedAgent =
    chatScopeKey && !scopedDeviceKey ? agents.find(agent => agentKey(agent) === chatScopeKey) : undefined
  const scopedDevice = scopedDeviceKey ? machineGroups.find(group => group.key === scopedDeviceKey) : undefined

  const savedLocalDefault =
    defaultRoute &&
    agentMachine(defaultRoute.connectionId) === agentMachine(owner) &&
    profiles.some(item => item.name === defaultRoute.profile)
      ? defaultRoute.profile
      : null

  const defaultProfile = savedLocalDefault ?? profiles.find(item => item.is_default)?.name ?? 'default'

  // The button's own target: the scoped agent when one is selected, or an agent on the scoped device;
  // otherwise the agent of the chat being viewed (so, after a pick, the agent just used), else the
  // most recently used one.
  const scopedDeviceAgent = scopedDeviceKey
    ? ranked.find(agent => machineOrderKey(agent.connectionId) === scopedDeviceKey)
    : undefined
  const selected =
    scopedAgent ??
    (scopedDeviceKey ? scopedDeviceAgent : (agents.find(agent => agentKey(agent) === viewedAgent) ?? ranked[0]))

  const scopeLabel = scopedAgent
    ? qualifiedAgentLabel(scopedAgent.label, scopedAgent.gateway)
    : scopedDevice
      ? scopedDevice.label
      : c.allAgents
  const scopeValue = chatScopeKey ?? ALL_AGENTS_SCOPE

  function changeOpen(next: boolean) {
    if (next && !open) {
      picked.current = false

      recordIaAction('ia.new_session.sidebar')

      recordIaAction('ia.new_session.picker_opened')

      if (!$focusedStoredSessionId.get()) {
        recordIaAction('ia.new_session.picker_on_new')
      }
    } else if (!next && open && !picked.current) {
      recordIaAction('ia.new_session.dismissed')
    }

    setOpen(next)
  }

  /** Classic's workspace "+" rule for a click (HADESK-437, #166424): once main holds a chat the new
   *  chat stacks as a tab instead of replacing it, and a ⌘/⌃-click always stacks. A Webapp tab's
   *  plain click stays navigation (its URL names main). The keyboard shortcut passes no click and
   *  keeps its own behaviour (⌘T is the new-tab chord). */
  function stackedAsTab(click: ClickModifiers | undefined, target: Parameters<NewSessionSplitHandler>[1]): boolean {
    if (!click || !onSplit || !sidebarNewChatOpensNewTab(click)) {
      return false
    }

    noteUserSessionOpen()
    onSplit('center', target)

    return true
  }

  /** The row's command. Answers whether it opened a chat, so the keyboard shortcut falls back to the
   *  shell's own fresh draft when this row has nothing to start (see the claim below). */
  function request(click?: ClickModifiers): boolean {
    picked.current = true
    changeOpen(false)

    if (selected) {
      recordIaAction('ia.new_session.specific')
      clearPendingPortalProjectNewChat()

      if (onStartAgent) {
        onStartAgent(selected)

        return true
      }

      if (!stackedAsTab(click, newSessionSplitTarget(selected))) {
        startSimplifiedAgentSession(selected)
      }

      return true
    }

    if (onStartAgent || !onFallback) {
      return false
    }

    clearPendingPortalProjectNewChat()

    if (!stackedAsTab(click, {})) {
      onFallback()
    }

    return true
  }

  // Picking a scope narrows the Chats list and drills the sidebar to it: a device opens its agent
  // list, an agent opens its session list, All agents returns to the device list. In Workspaces
  // mode the picker offers concrete agents only and starts a chat for the chosen agent.
  function pickScope(value: string) {
    picked.current = true

    if (onStartAgent) {
      const agent = agents.find(item => agentKey(item) === value)

      if (agent) {
        recordIaAction('ia.new_session.specific')
        clearPendingPortalProjectNewChat()
        onStartAgent(agent)
      }

      return
    }

    $portalChatScope.set(value)
    $portalAgentDrill.set(drillForChatScope(value, agents))
  }

  // The blank entry is an action, not a scope: it starts the default agent's chat as before.
  function startBlank() {
    picked.current = true
    recordIaAction('ia.new_session.default')
    const target = { connectionId: owner, profile: defaultProfile }
    clearPendingPortalProjectNewChat()

    if (!stackedAsTab({}, newSessionSplitTarget(target))) {
      startSimplifiedAgentSession(target)
    }
  }

  const onCommand = useEffectEvent(() => {
    recordIaAction('ia.new_session.command')

    return request()
  })

  // The claim answers the shortcut: a row with no agent to start and no fresh-draft action of its own
  // (a picker-only mount) returns false, so `session.new` runs the shell's own draft instead of
  // swallowing the chord on a row the user cannot reach. Workspaces mode is not the Chats shortcut.
  useEffect(() => {
    if (workspaceMode) {
      return
    }

    return claimSimplifiedNewSession(() => onCommand())
  }, [workspaceMode])

  if (hidden) {
    return null
  }

  const pickerAgent = workspaceMode ? selected : scopedAgent
  const pickerAgentLabel = pickerAgent ? qualifiedAgentLabel(pickerAgent.label, pickerAgent.gateway) : ''
  const pickerTriggerLabel = workspaceMode ? pickerAgentLabel : scopeLabel
  const pickerValue = workspaceMode ? (selected ? agentKey(selected) : '') : scopeValue

  const button = (
    <Button
      aria-label={buttonLabel}
      className="portal-new-session-main"
      onClick={event => {
        recordAction('session.new', 'click')
        recordIaAction('ia.new_session.sidebar')
        request(event)
      }}
      variant="ghost"
    >
      <IconMessage aria-hidden className="portal-new-session-icon" />
      <span className="portal-new-session-label">{buttonLabel}</span>
      {!workspaceMode && shortcut && (
        <KbdCombo aria-hidden className="portal-kbd" combo={shortcut} data-slot="new-session-shortcut" />
      )}
    </Button>
  )

  return (
    <div className="portal-new-session" data-slot="new-session-split" ref={splitButton}>
      <NewSessionSplitSource
        label={buttonLabel}
        onSplit={workspaceMode ? undefined : onSplit}
        target={newSessionSplitTarget(selected)}
      >
        {button}
      </NewSessionSplitSource>
      {agents.length > 1 && (
        <DropdownMenu onOpenChange={changeOpen} open={open}>
          <Tip className={open ? 'hidden' : undefined} label={`${menuLabel}: ${pickerTriggerLabel}`}>
            <DropdownMenuTrigger asChild>
              <Button
                aria-label={`${menuLabel}: ${pickerTriggerLabel}`}
                className="portal-new-session-picker"
                variant="ghost"
              >
                {pickerAgent ? (
                  <AgentOrb connectionId={pickerAgent.connectionId} profile={pickerAgent.profile} size={20} />
                ) : (
                  <Codicon
                    className="portal-new-session-scope-icon"
                    name={scopedDevice ? 'device-desktop' : 'comment-discussion'}
                  />
                )}
                <span className="portal-new-session-scope">
                  {pickerAgent
                    ? pickerAgent.label
                    : scopedDevice && !workspaceMode
                      ? scopedDevice.label
                      : c.allAgents}
                  {pickerAgent && pickerAgent.label !== pickerAgent.gateway && (
                    <span className="portal-new-session-scope-machine"> · {pickerAgent.gateway}</span>
                  )}
                </span>
                <ChevronDown aria-hidden className="portal-section-chevron" />
              </Button>
            </DropdownMenuTrigger>
          </Tip>
          <DropdownMenuContent align="end" className="new-session-picker" style={{ width: pickerWidth }}>
            <DropdownMenuLabel className="new-session-picker-label">{menuLabel}</DropdownMenuLabel>
            <DropdownMenuRadioGroup onValueChange={pickScope} value={pickerValue}>
              {!workspaceMode && (
                <DropdownMenuRadioItem
                  aria-label={c.allAgents}
                  className="new-session-option"
                  textValue={c.allAgents}
                  value={ALL_AGENTS_SCOPE}
                >
                  <span className="new-session-option-body">
                    <span aria-hidden className="new-session-option-tile">
                      <Codicon name="comment-discussion" />
                    </span>
                    <span className="new-session-option-name">{c.allAgents}</span>
                  </span>
                </DropdownMenuRadioItem>
              )}
              {machineGroups.map(group => (
                <DropdownMenuGroup key={group.key}>
                  {!workspaceMode && (
                    <DropdownMenuRadioItem
                      aria-label={`${group.label} · ${c.device}`}
                      className="new-session-option new-session-scope-device"
                      textValue={group.label}
                      value={deviceScopeKey(group.key)}
                    >
                      <span className="new-session-option-body">
                        <span aria-hidden className="new-session-option-tile">
                          <Codicon name="device-desktop" />
                        </span>
                        <span className="new-session-option-name">{group.label}</span>
                      </span>
                    </DropdownMenuRadioItem>
                  )}
                  {group.agents.length > 0 && (
                    <div aria-label={group.label} className="new-session-scope-children" role="group">
                      {group.agents.map(agent => (
                        <DropdownMenuRadioItem
                          aria-label={qualifiedAgentLabel(agent.label, agent.gateway)}
                          className="new-session-option new-session-scope-agent"
                          key={agent.id}
                          textValue={agent.label}
                          value={agentKey(agent)}
                        >
                          <span className="new-session-option-body">
                            <AgentOrb connectionId={agent.connectionId} profile={agent.profile} size={22} />
                            <span className="new-session-option-name">{agent.label}</span>
                            {agent.label === agent.gateway ? null : (
                              <span className="new-session-option-meta">{agent.gateway}</span>
                            )}
                          </span>
                        </DropdownMenuRadioItem>
                      ))}
                    </div>
                  )}
                </DropdownMenuGroup>
              ))}
            </DropdownMenuRadioGroup>
            {!workspaceMode && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="new-session-option" onSelect={startBlank} textValue={c.blank}>
                  <span className="new-session-option-body">
                    <span aria-hidden className="new-session-option-tile">
                      <Codicon name="circle-outline" />
                    </span>
                    <span className="new-session-option-name">
                      {c.blank}
                      <span className="new-session-option-hint">{c.blankHint}</span>
                    </span>
                  </span>
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  )
}
