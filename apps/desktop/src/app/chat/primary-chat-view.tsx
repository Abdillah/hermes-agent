import type { ConnectionState } from '@hermes/shared'
import { useStore } from '@nanostores/react'
import { useMemo } from 'react'

import { $activeConnectionId } from '@/store/connections'
import { $gateway } from '@/store/gateway'
import { $activeGatewayProfile } from '@/store/profile'
import { $gatewayState } from '@/store/session'

import { latestChatActions } from '../contrib/latest-actions'
import type { WiringActions } from '../contrib/types'
import { ModelMenuPanel } from '../shell/model-menu-panel'
import { ReasoningMenuPanel } from '../shell/reasoning-menu-panel'

import { type ComposerScope, ComposerScopeProvider } from './composer/scope'
import { type SessionView, SessionViewProvider } from './session-view'

import { ChatView, type ChatViewProps } from '.'

/**
 * Explicit, non-global wiring for a primary chat surface. A wired instance
 * reads no window-level primary-session/profile/gateway atoms and writes no
 * globals through them: the owning surface supplies its session view, composer
 * scope, and the complete ChatView prop bag. Used by Workspaces (and future
 * surfaces) to host a Chats-shaped primary chat without taking over Chats'
 * window primary selection.
 */
export interface PrimaryChatWiring {
  view: SessionView
  composerScope?: ComposerScope
  chatProps: ChatViewProps
}

export interface PrimaryChatSurfaceProps {
  /** Required for the default (global-wired) surface. */
  actions?: WiringActions
  /** When supplied, renders the wired instance without reading global defaults. */
  wiring?: PrimaryChatWiring
}

export interface PrimaryChatViewProps extends ChatViewProps {
  view: SessionView
  composerScope?: ComposerScope
}

/** Pure chat shell: no global session/profile/gateway subscriptions — only
 *  the supplied SessionView/composer scope and ChatView props. */
export function PrimaryChatView({ view, composerScope, ...chatProps }: PrimaryChatViewProps) {
  const chat = <ChatView {...chatProps} />

  return (
    <SessionViewProvider value={view}>
      {composerScope ? <ComposerScopeProvider value={composerScope}>{chat}</ComposerScopeProvider> : chat}
    </SessionViewProvider>
  )
}

interface GlobalPrimaryChatWiring {
  actions: WiringActions
  activeConnectionId: string | null
  activeGatewayProfile: string
  gateway: ReturnType<typeof $gateway.get>
  gatewayState: ConnectionState
}

interface WiredPrimaryChatSurfaceProps {
  wiring: GlobalPrimaryChatWiring
}

function WiredPrimaryChatSurface({ wiring }: WiredPrimaryChatSurfaceProps) {
  const { actions, activeConnectionId, activeGatewayProfile, gateway, gatewayState } = wiring
  const requestGateway = actions.requestGateway

  const modelMenuContent = useMemo(
    () =>
      gatewayState === 'open' ? (
        <ModelMenuPanel
          gateway={gateway || undefined}
          onFollowDefaultModel={actions.followDefaultModel}
          onSelectModel={actions.selectModel}
          ownerConnectionId={activeConnectionId || undefined}
          profile={activeGatewayProfile}
          requestGateway={requestGateway}
        />
      ) : null,
    [actions, activeConnectionId, activeGatewayProfile, gateway, gatewayState, requestGateway]
  )

  const reasoningMenuContent = useMemo(
    () =>
      gatewayState === 'open' ? (
        <ReasoningMenuPanel
          gateway={gateway || undefined}
          onSelectModel={actions.selectModel}
          ownerConnectionId={activeConnectionId || undefined}
          profile={activeGatewayProfile}
          requestGateway={requestGateway}
        />
      ) : null,
    [actions, activeConnectionId, activeGatewayProfile, gateway, gatewayState, requestGateway]
  )

  const chatActions = useMemo(() => latestChatActions(actions), [actions])

  return (
    <ChatView
      gateway={gateway}
      modelMenuContent={modelMenuContent}
      modelOptionsOwnerConnectionId={activeConnectionId || undefined}
      modelOptionsProfile={activeGatewayProfile}
      onChangeCwd={actions.changeSessionCwd}
      reasoningMenuContent={reasoningMenuContent}
      requestModelOptionsForOwner={requestGateway}
      {...chatActions}
    />
  )
}

/** Default instance: wired to the window's global primary session/profile/gateway atoms. */
function GlobalPrimaryChatSurface({ actions }: { actions: WiringActions }) {
  const activeConnectionId = useStore($activeConnectionId)
  const activeGatewayProfile = useStore($activeGatewayProfile)
  const gateway = useStore($gateway)
  const gatewayState = useStore($gatewayState)

  return (
    <WiredPrimaryChatSurface wiring={{ actions, activeConnectionId, activeGatewayProfile, gateway, gatewayState }} />
  )
}

/** The primary chat surface. Shared by the workspace pane's route table so
 *  Chats renders the exact same ChatView (header, transcript, composer, model
 *  menus); `wiring` lets another surface host an independent primary chat. */
export function PrimaryChatSurface({ actions, wiring }: PrimaryChatSurfaceProps) {
  if (wiring) {
    return <PrimaryChatView composerScope={wiring.composerScope} view={wiring.view} {...wiring.chatProps} />
  }

  if (!actions) {
    throw new Error('PrimaryChatSurface requires either `actions` or `wiring`')
  }

  return <GlobalPrimaryChatSurface actions={actions} />
}
