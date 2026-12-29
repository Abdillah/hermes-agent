import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { $apiRequestScope } from '@/api/client'
import * as apiClient from '@/api/client'
import * as sessionsApi from '@/api/sessions'
import { useSessionListActions } from '@/app/session/hooks/use-session-list-actions'
import { StableNavigateProvider } from '@/app/stable-navigate'
import { SidebarProvider } from '@/components/ui/sidebar'
import { RootTooltipProvider } from '@/components/ui/tooltip'
import { $pluginRecords } from '@/contrib/plugins-store'
import { $openBotChat, $pendingBotOpen } from '@/plugins/hermes-bots/bot-state'
import { $botMeta, $lastRoster } from '@/plugins/hermes-bots/data'
import { $groupChats } from '@/plugins/hermes-bots/group-chat'
import { botsText } from '@/plugins/hermes-bots/i18n'
import { openRosterBot } from '@/plugins/hermes-bots/roster-actions'
import {
  $hiddenSidebarAgents,
  $hiddenSidebarAgentsExpanded,
  $portalChatScope,
  $sidebarAgentExpanded,
  $sidebarAgentScroll,
  agentSidebarKey,
  setSidebarAgentHidden
} from '@/store/agent-sidebar-preferences'
import * as confirmStore from '@/store/confirm'
import { $connectionsRegistry } from '@/store/connection-registry-state'
import { $fleetRoster } from '@/store/fleet-roster'
import {
  $pinnedSessionIds,
  $sessionsLimit,
  $sidebarOpen,
  $sidebarRecentsOpen,
  $sidebarShowArchived,
  $sidebarStatusFilter,
  requestSessionSearchFocus,
  setSidebarOpen,
  SIDEBAR_SESSIONS_PAGE_SIZE
} from '@/store/layout'
import { resetPortalAgentDrill } from '@/store/portal-agent-drill'
import {
  $portalCarriedSessions,
  $portalDetachedSessionIds,
  $portalNoProjectPreviewSessions,
  carryPortalSession,
  setPortalNoProjectPreviewSessions
} from '@/store/portal-projects-carried'
import { resetDetachedPortalSessionHydration } from '@/store/portal-projects-sync'
import type * as ProfileModule from '@/store/profile'
import {
  $activeGatewayProfile,
  $profiles,
  $profileScope,
  $sessionListProfileScope,
  $showAllProfiles,
  ALL_PROFILES,
  newSessionInProfile
} from '@/store/profile'
import { $worktreeDialog } from '@/store/projects'
import {
  $cronSessions,
  $freshDraftReady,
  $gatewayState,
  $messagingPlatformTotals,
  $messagingSessions,
  $messagingTruncated,
  $selectedStoredSessionId,
  $sessionProfilesTruncated,
  $sessions,
  $sessionsLoadError,
  $sessionsLoading
} from '@/store/session'
import { resetSessionPinMirror } from '@/store/session-pin-sync'
import { tombstoneSessions, untombstoneSessions } from '@/store/session-removal'
import { $sessionTiles } from '@/store/session-states'
import { $sessionWindows } from '@/store/session-windows'
import { $settingsScopeProfile } from '@/store/settings-scope'
import { setPortalPreferred } from '@/store/shell-variant'
import { $archivedSessions } from '@/store/sidebar-archive'
import { deferred } from '@/test/deferred'
import { makeSessionInfo } from '@/test/session-info'

import { AGENT_CHAT_CAP } from './portal/agent-chat-cap'
import { deviceScopeKey } from './portal/chat-scope'
import { PortalSidebar } from './portal/portal-sidebar'
import { $simplifiedPinnedRows } from './use-simplified-pin-writes'

vi.mock('@/plugins/hermes-bots/roster-actions', () => ({ openRosterBot: vi.fn(async () => true) }))
vi.mock('@/plugins/hermes-bots/create-dialog', () => ({ CreateGroupChatDialog: () => <div role="dialog" /> }))
// Bot Mode's copy hook reads the plugin runtime, which this harness never boots: bind it to the
// bundles directly, as the other Bot Mode component tests do (botsText()).
vi.mock('@/plugins/hermes-bots/i18n', async original =>
  (await import('@/test/bots-screen-mocks')).botsI18nMock(original)
)

vi.mock('@/store/profile', async importOriginal => ({
  ...(await importOriginal<typeof ProfileModule>()),
  ensureGatewayProfile: vi.fn(async () => {}),
  newSessionInProfile: vi.fn()
}))
describe('Portal sidebar', () => {
  const Sidebar = PortalSidebar
  const navigate = vi.fn()
  const resume = vi.fn()

  const noop = () => {}

  function Route() {
    return <output data-testid="route">{useLocation().search}</output>
  }

  function mount(overrides: Partial<ComponentProps<typeof PortalSidebar>> = {}) {
    return render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <StableNavigateProvider>
            <RootTooltipProvider>
              <SidebarProvider>
                <Sidebar
                  currentView="chat"
                  onArchiveSession={noop}
                  onBranchSession={noop}
                  onDeleteSession={noop}
                  onLoadMoreSessions={noop}
                  onManageCronJob={noop}
                  onNavigate={navigate}
                  onNewSessionInWorkspace={noop}
                  onNewSessionSplit={noop}
                  onResumeSession={resume}
                  onRetrySessions={noop}
                  onTriggerCronJob={async () => {}}
                  {...overrides}
                />
                <Route />
              </SidebarProvider>
            </RootTooltipProvider>
          </StableNavigateProvider>
        </MemoryRouter>
      </QueryClientProvider>
    )
  }

  /** Types into session search, bringing the field out from the header's search button first. */
  function searchFor(value: string) {
    if (!screen.queryByRole('textbox', { name: 'Search sessions' })) {
      fireEvent.click(screen.getByRole('button', { name: 'Search sessions' }))
    }

    fireEvent.change(screen.getByRole('textbox', { name: 'Search sessions' }), { target: { value } })
  }

  beforeEach(() => {
    $hiddenSidebarAgents.set([])
    $hiddenSidebarAgentsExpanded.set(false)
    // Existing fixtures exercise the All-agents overview (the default first-run scope is covered
    // by the dedicated scope tests below).
    $portalChatScope.set('all')
    resetPortalAgentDrill()
    $sidebarAgentExpanded.set({})
    $sidebarAgentScroll.set(0)
    setPortalPreferred(true)
    $apiRequestScope.set({ connectionId: null, profile: null })
    $gatewayState.set('idle')
    $selectedStoredSessionId.set(null)
    $sessionTiles.set([])
    $openBotChat.set(null)
    $pendingBotOpen.set(null)
    vi.mocked(openRosterBot).mockClear()
    $connectionsRegistry.set(null)
    $fleetRoster.set(null)
    $profiles.set([
      { name: 'default', is_default: true },
      { name: 'research', display_name: 'Research', is_default: false }
    ] as typeof $profiles.value)
    $sessions.set([
      makeSessionInfo({ id: 'pinned', title: 'Pinned plan', profile: 'research', pinned: true }),
      makeSessionInfo({ id: 'regular', title: 'Regular chat', profile: 'default' })
    ])
    $sessionsLoading.set(false)
    $sessionsLoadError.set(false)
    $messagingTruncated.set(false)
    $messagingPlatformTotals.set({})
    $sessionProfilesTruncated.set({})
    $messagingSessions.set([])
    $cronSessions.set([])
    $pinnedSessionIds.set([])
    $botMeta.set({})
    $groupChats.set({})
    $lastRoster.set([])
    $worktreeDialog.set(null)
    $portalCarriedSessions.set({})
    $portalDetachedSessionIds.set({})
    $portalNoProjectPreviewSessions.set({})
    resetDetachedPortalSessionHydration()
    $sidebarRecentsOpen.set(true)
    $sidebarShowArchived.set(false)
    $archivedSessions.set([])
    navigate.mockClear()
    resume.mockClear()
  })
  afterEach(async () => {
    cleanup()
    // Radix restores focus on the next task; finish before JSDOM is torn down.
    const { promise, resolve } = Promise.withResolvers<void>()
    setTimeout(resolve, 0)
    await promise
    $simplifiedPinnedRows.set(new Map())
    // A sidebar pin write records module-global pin-sync state (guards, the local pin set).
    resetSessionPinMirror()
    $pluginRecords.set({})
    $botMeta.set({})
    $groupChats.set({})
    $sessionsLimit.set(SIDEBAR_SESSIONS_PAGE_SIZE)
    $sessionWindows.set({})
    $lastRoster.set([])
    $worktreeDialog.set(null)
    vi.restoreAllMocks()
    setPortalPreferred(false)
    $sessions.set([])
    $archivedSessions.set([])
    $sidebarShowArchived.set(false)
    $sessionTiles.set([])
    $apiRequestScope.set({ connectionId: null, profile: null })
    $gatewayState.set('idle')
    $selectedStoredSessionId.set(null)
    $openBotChat.set(null)
    $pendingBotOpen.set(null)
    $fleetRoster.set(null)
    resetPortalAgentDrill()
    $portalChatScope.set('all')
  })
  // A chat older than the loaded window, moved out of its project in this window, has no loaded row.
  it('lists an older chat moved out of its project under its agent until it is archived', () => {
    const older = makeSessionInfo({
      id: 'moved-older',
      last_active: 1,
      profile: 'default',
      started_at: 1,
      title: 'Older moved chat'
    })

    carryPortalSession({ connectionId: null, profile: 'default' }, 'moved-older', '', {
      hydrated: older,
      loaded: false
    })
    // A carried copy never shadows the chat's loaded row.
    const stale = makeSessionInfo({ id: 'regular', profile: 'default', title: 'Stale carried copy' })
    carryPortalSession({ connectionId: null, profile: 'default' }, 'regular', '', { hydrated: stale, loaded: false })
    mount()

    expect(screen.getByText('Older moved chat')).toBeTruthy()
    expect(screen.getByText('Regular chat')).toBeTruthy()
    expect(screen.queryByText('Stale carried copy')).toBeNull()

    act(() => tombstoneSessions(['moved-older']))
    expect(screen.queryByText('Older moved chat')).toBeNull()
    untombstoneSessions(['moved-older'])
  })

  it('lists an older detached chat from __no_project__ preview after reload without duplicating once loaded', () => {
    const olderDetached = makeSessionInfo({
      id: 'older-detached',
      last_active: 1,
      profile: 'default',
      project_id: '',
      started_at: 1,
      title: 'Detached after reload'
    })

    setPortalNoProjectPreviewSessions({ connectionId: null, profile: 'default' }, [olderDetached])
    mount()

    expect(screen.getAllByText('Detached after reload')).toHaveLength(1)

    // When Load more later loads the same session into $sessions with an updated title, it deduplicates cleanly.
    act(() => {
      $sessions.set([...$sessions.get(), { ...olderDetached, title: 'Detached after reload (loaded)' }])
    })

    expect(screen.queryByText('Detached after reload')).toBeNull()
    expect(screen.getAllByText('Detached after reload (loaded)')).toHaveLength(1)
  })

  it('does not list a carried chat of this machine under a remote one', () => {
    $apiRequestScope.set({ connectionId: 'remote-b', profile: 'default' })

    const older = makeSessionInfo({
      id: 'moved-here',
      last_active: 1,
      profile: 'default',
      started_at: 1,
      title: 'Carried local chat'
    })

    carryPortalSession({ connectionId: null, profile: 'default' }, 'moved-here', '', { hydrated: older, loaded: false })
    mount()

    expect(screen.getByText('Regular chat')).toBeTruthy()
    expect(screen.queryByText('Carried local chat')).toBeNull()
  })

  it('does not list a __no_project__ preview chat of this machine under a remote one', () => {
    $apiRequestScope.set({ connectionId: 'remote-b', profile: 'default' })

    const olderLocal = makeSessionInfo({
      id: 'preview-local',
      last_active: 1,
      profile: 'default',
      project_id: '',
      started_at: 1,
      title: 'Local loose preview'
    })
    const olderRemote = makeSessionInfo({
      connection_id: 'remote-b',
      id: 'preview-remote',
      last_active: 1,
      profile: 'default',
      project_id: '',
      started_at: 1,
      title: 'Remote loose preview'
    })

    setPortalNoProjectPreviewSessions({ connectionId: null, profile: 'default' }, [olderLocal])
    setPortalNoProjectPreviewSessions({ connectionId: 'remote-b', profile: 'default' }, [olderRemote])
    mount()

    expect(screen.getByText('Regular chat')).toBeTruthy()
    expect(screen.getByText('Remote loose preview')).toBeTruthy()
    expect(screen.queryByText('Local loose preview')).toBeNull()
  })

  it('mounts the one Worktree dialog, so ⌘⇧B and the git row open it in the redesign', async () => {
    mount()
    expect(screen.queryByRole('dialog')).toBeNull()

    act(() => $worktreeDialog.set({ repoPath: '/repo' }))

    expect(await screen.findByRole('dialog')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'New worktree' })).toBeTruthy()
  })

  it('focuses session search after reopening and remounting the redesigned sidebar', async () => {
    for (const initiallyOpen of [true, false, true]) {
      act(() => setSidebarOpen(initiallyOpen))
      const sidebar = mount()
      act(() => requestSessionSearchFocus())
      await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('textbox')))
      expect($sidebarOpen.get()).toBe(true)
      sidebar.unmount()
    }
  })

  it('keeps search behind the header button: it reveals and focuses the field, and Escape or the button puts it away', async () => {
    mount()
    const toggle = screen.getByRole('button', { name: 'Search sessions' })
    expect(screen.queryByRole('textbox', { name: 'Search sessions' })).toBeNull()
    expect(toggle.getAttribute('aria-expanded')).toBe('false')

    fireEvent.click(toggle)
    const field = screen.getByRole('textbox', { name: 'Search sessions' })
    await waitFor(() => expect(document.activeElement).toBe(field))
    expect(toggle.getAttribute('aria-expanded')).toBe('true')

    fireEvent.keyDown(field, { key: 'Escape' })
    expect(screen.queryByRole('textbox', { name: 'Search sessions' })).toBeNull()
    expect(document.activeElement).toBe(toggle)

    // Putting the search away ends it: it comes back empty.
    searchFor('missing')
    fireEvent.click(toggle)
    expect(screen.queryByRole('textbox', { name: 'Search sessions' })).toBeNull()
    fireEvent.click(toggle)
    expect((screen.getByRole('textbox', { name: 'Search sessions' }) as HTMLInputElement).value).toBe('')
  })

  it('gives session search New chat’s own row, so nothing under it moves when the field comes out', () => {
    const { container } = mount()
    const content = container.querySelector('.portal-sidebar-content')!
    // The slot the header hands down: New chat's row, or the search field standing in its place.
    const leadSlot = () =>
      [...content.children].findIndex(child =>
        child.matches('[data-slot="new-session-split"], .portal-sidebar-search-row')
      )

    const slot = leadSlot()
    expect(slot).toBeGreaterThan(0)
    expect(container.querySelector('[data-slot="new-session-split"]')).toBeTruthy()
    expect(container.querySelector('.portal-sidebar-search-row')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Search sessions' }))

    // One row, not two: the field took New chat's place instead of sitting under it.
    expect(screen.getByRole('textbox', { name: 'Search sessions' })).toBeTruthy()
    expect(container.querySelector('[data-slot="new-session-split"]')).toBeNull()
    expect(container.querySelector('.portal-sidebar-search-row')).toBeTruthy()
    expect(leadSlot()).toBe(slot)

    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Search sessions' }), { key: 'Escape' })
    expect(screen.queryByRole('textbox', { name: 'Search sessions' })).toBeNull()
    expect(container.querySelector('[data-slot="new-session-split"]')).toBeTruthy()
    expect(container.querySelector('.portal-sidebar-search-row')).toBeNull()
    expect(leadSlot()).toBe(slot)
  })

  it('highlights the focused chat owner without switching the ambient agent', () => {
    $activeGatewayProfile.set('default')
    $selectedStoredSessionId.set('pinned')
    mount()
    const research = screen.getByRole('group', { name: /^Research ·/ })
    const defaultAgent = screen.getByRole('group', { name: /^Hermes ·/ })
    expect(research.getAttribute('aria-current')).toBe('true')
    expect(defaultAgent.hasAttribute('aria-current')).toBe(false)

    act(() => $selectedStoredSessionId.set('regular'))
    expect(defaultAgent.getAttribute('aria-current')).toBe('true')
    expect(research.hasAttribute('aria-current')).toBe(false)
    expect($activeGatewayProfile.get()).toBe('default')
  })

  it('shows server-pinned chats first under their agent and resumes the exact session', () => {
    mount()
    // No standalone Pinned section: the chat lives once, under its owning agent.
    expect(screen.queryByRole('region', { name: 'Pinned' })).toBeNull()
    expect(screen.getAllByText('Pinned plan')).toHaveLength(1)

    const research = screen.getByRole('group', { name: /^Research ·/ })
    const agentGroup = screen.getByRole('group', { name: /^Hermes ·/ })

    expect(within(research).getByText('Pinned plan')).toBeTruthy()
    expect(within(agentGroup).queryByText('Pinned plan')).toBeNull()
    expect(within(agentGroup).getAllByRole('button', { name: 'Hermes' })).toHaveLength(1)
    expect(within(research).getAllByRole('button', { name: 'Research' })).toHaveLength(1)
    expect(screen.queryByRole('button', { name: 'Bot Chat' })).toBeNull()
    expect(within(agentGroup).queryByText('Chats', { exact: true })).toBeNull()
    expect(screen.queryByLabelText('Agents: research')).toBeNull()

    fireEvent.click(within(research).getByText('Pinned plan'))
    expect(resume).toHaveBeenCalledWith('pinned', expect.objectContaining({ profile: 'research' }))

    fireEvent.click(screen.getByText('Regular chat'))
    expect(resume).toHaveBeenCalledWith('regular', expect.objectContaining({ profile: 'default' }))
  })
  it('hides only the chosen machine’s agent, preserves its chats in search, and restores it after remount', async () => {
    vi.spyOn(apiClient, 'hermesApi').mockResolvedValue({ results: [] })
    $sessions.set([
      makeSessionInfo({ id: 'a', title: 'Alpha notes', profile: 'research', connection_id: 'alpha', pinned: true }),
      makeSessionInfo({ id: 'b', title: 'Beta notes', profile: 'research', connection_id: 'beta' })
    ])
    $profiles.set([])
    const original = $sessions.get()
    const view = mount()
    fireEvent.keyDown(
      within(screen.getByRole('group', { name: /^research · alpha$/i })).getByRole('button', {
        name: /^Agent actions:/
      }),
      { key: 'Enter' }
    )
    fireEvent.click(await screen.findByRole('menuitem', { name: /Hide from chat list/ }))
    expect($hiddenSidebarAgents.get()).toEqual([agentSidebarKey({ connectionId: 'alpha', profile: 'research' })])
    expect(screen.queryByText('Alpha notes')).toBeNull()
    expect(screen.getByText('Beta notes')).toBeTruthy()
    expect($sessions.get()).toBe(original)
    searchFor('Alpha notes')
    fireEvent.click(screen.getAllByText('Alpha notes')[0])
    expect(resume).toHaveBeenCalledWith('a', expect.objectContaining({ connection_id: 'alpha', profile: 'research' }))
    view.unmount()
    mount()
    expect(screen.queryByText('Alpha notes')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Hidden agents/ }))
    fireEvent.click(screen.getByRole('button', { name: /^Show: research · alpha$/i }))
    expect(screen.getAllByText('Alpha notes')).toHaveLength(1)
    expect($hiddenSidebarAgents.get()).toEqual([])
    expect($sessions.get()).toBe(original)
  })

  it('pages older chats only inside the expanded agent whose list is truncated (HADESK-268)', async () => {
    $sessions.set([
      ...$sessions.get(),
      makeSessionInfo({ id: 'research-note', title: 'Research note', profile: 'research' })
    ])
    $sessionProfilesTruncated.set({ default: true })
    const loadMore = vi.fn()
    mount({ onLoadMoreSessions: loadMore })
    const hermes = () => screen.getByRole('group', { name: /^Hermes ·/ })

    // The one Load more sits in the truncated agent's own list, not at the foot of the sidebar.
    expect(await screen.findAllByRole('button', { name: 'Load more' })).toHaveLength(1)
    expect(within(hermes()).getByRole('button', { name: 'Load more' })).toBeTruthy()
    expect(
      within(screen.getByRole('group', { name: /^Research ·/ })).queryByRole('button', { name: 'Load more' })
    ).toBeNull()
    fireEvent.click(within(hermes()).getByRole('button', { name: 'Load more' }))
    expect(loadMore).toHaveBeenCalledTimes(1)

    // A collapsed agent offers its Expand toggle, never paging.
    fireEvent.click(screen.getByRole('button', { name: 'Collapse: Hermes' }))
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Expand: Hermes' }))
    expect(await within(hermes()).findByRole('button', { name: 'Load more' })).toBeTruthy()
  })
  it('auto-expands loaded chats and pages older ones in one click (HADESK-837)', async () => {
    $sessions.set(Array.from({ length: 20 }, (_, i) => makeSessionInfo({ id: `older-${i}`, profile: 'default' })))
    $sessionProfilesTruncated.set({ default: true })
    const loadMore = vi.fn()
    mount({ onLoadMoreSessions: loadMore })
    const hermes = () => screen.getByRole('group', { name: /^Hermes ·/ })
    expect(within(hermes()).queryByRole('button', { name: /Show more/ })).toBeNull()
    fireEvent.click(await within(hermes()).findByRole('button', { name: 'Load more' }))
    expect(loadMore).toHaveBeenCalledTimes(1)
  })

  // HADESK-489: only the window's own machine reported truncation, so another machine's agent stopped at page one.
  it('pages older chats inside an agent on another machine once its window comes back full', async () => {
    const chat = (connection_id: string, n: number) =>
      makeSessionInfo({
        id: `${connection_id}-${n}`,
        connection_id,
        profile: 'default',
        title: `${connection_id} chat ${n}`
      })
    $sessions.set([chat('lan', 1), chat('lan', 2), chat('lan', 3), chat('studio', 1)])
    $sessionsLimit.set(3)
    const loadMore = vi.fn()
    mount({ onLoadMoreSessions: loadMore })
    const lan = await screen.findByRole('group', { name: /· lan$/ })

    fireEvent.click(await within(lan).findByRole('button', { name: 'Load more' }))
    expect(loadMore).toHaveBeenCalledTimes(1)
    // A machine whose chats all fit in the window has nothing older to page.
    expect(
      within(screen.getByRole('group', { name: /· studio$/ })).queryByRole('button', { name: 'Load more' })
    ).toBeNull()
  })

  it('keeps Load more on another machine whose read of the raised page failed', async () => {
    const chat = (n: number) =>
      makeSessionInfo({ id: `lan-${n}`, connection_id: 'lan', profile: 'default', title: `lan chat ${n}` })
    $sessions.set([chat(1), chat(2), chat(3)])
    // Load more raised the page to 6; lan's read failed, so its rows are still the 3-row page.
    $sessionsLimit.set(6)
    $sessionWindows.set({ lan: 3 })
    mount()
    const lan = await screen.findByRole('group', { name: /· lan$/ })

    expect(await within(lan).findByRole('button', { name: 'Load more' })).toBeTruthy()
  })

  it('keeps an agent’s pinned chat and older-chat pager together while its card folds', async () => {
    $sessionProfilesTruncated.set({ research: true })
    mount()
    const research = () => screen.getByRole('group', { name: /^Research ·/ })

    expect(within(research()).getByText('Pinned plan')).toBeTruthy()
    expect(await within(research()).findByRole('button', { name: 'Load more' })).toBeTruthy()
    fireEvent.click(within(research()).getByRole('button', { name: 'Collapse: Research' }))
    expect(within(research()).queryByText('Pinned plan')).toBeNull()
    expect(within(research()).queryByRole('button', { name: 'Load more' })).toBeNull()
    fireEvent.click(within(research()).getByRole('button', { name: 'Expand: Research' }))
    expect(within(research()).getByText('Pinned plan')).toBeTruthy()
    expect(await within(research()).findByRole('button', { name: 'Load more' })).toBeTruthy()
  })

  it('keeps an unloaded messaging page reachable from the agents that may own it', async () => {
    $sessions.set([
      ...$sessions.get(),
      makeSessionInfo({ id: 'research-note', title: 'Research note', profile: 'research' })
    ])
    const telegram = makeSessionInfo({ id: 'tg', source: 'telegram', connection_id: 'local', profile: 'default' })
    $messagingSessions.set([telegram])
    $messagingTruncated.set(true)
    vi.spyOn(apiClient, 'hermesApi').mockResolvedValue({
      sessions: [telegram],
      total: 2,
      profile_totals: { default: 1, research: 1 }
    })
    const actions = renderHook(() => useSessionListActions({ profileScope: ALL_PROFILES }))
    mount({ onLoadMoreMessaging: actions.result.current.loadMoreMessagingForPlatform })
    const hermes = () => screen.getByRole('group', { name: /^Hermes ·/ })
    const research = () => screen.getByRole('group', { name: /^Research ·/ })

    // Which profile the unloaded Telegram chats belong to is not known yet: folding the agent whose
    // chat was loaded hands the pager to the agents still open.
    expect(await within(hermes()).findByRole('button', { name: 'Load more' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Collapse: Hermes' }))
    expect(await within(research()).findByRole('button', { name: 'Load more' })).toBeTruthy()

    // A page reports each profile's share: the other Telegram chat is Research's, so its pager stays
    // with Research even after Hermes opens again.
    fireEvent.click(within(research()).getByRole('button', { name: 'Load more' }))
    await waitFor(() => expect($messagingPlatformTotals.get()).toMatchObject({ 'research:telegram': 1 }))
    fireEvent.click(screen.getByRole('button', { name: 'Expand: Hermes' }))
    await waitFor(() =>
      expect(within(research()).getByRole('button', { name: 'Load more' }).hasAttribute('disabled')).toBe(false)
    )
    expect(within(hermes()).queryByRole('button', { name: 'Load more' })).toBeNull()
  })

  it('offers Show less after a page only when folding would hide a chat', async () => {
    $sessionProfilesTruncated.set({ default: true })
    mount()
    const hermes = () => screen.getByRole('group', { name: /^Hermes ·/ })

    fireEvent.click(await within(hermes()).findByRole('button', { name: 'Load more' }))
    expect(within(hermes()).queryByRole('button', { name: 'Show less' })).toBeNull()
  })

  it('retains agent expansion across navigation remounts and hide/show', () => {
    $sessions.set([
      ...$sessions.get(),
      makeSessionInfo({ id: 'research-note', title: 'Research note', profile: 'research' })
    ])
    const view = mount()
    fireEvent.click(screen.getByRole('button', { name: 'Collapse: Research' }))
    expect(within(screen.getByRole('group', { name: /^Research ·/ })).queryByText('Research note')).toBeNull()
    view.unmount()
    mount()
    expect(screen.getByRole('button', { name: 'Expand: Research' }).getAttribute('aria-expanded')).toBe('false')
    expect(within(screen.getByRole('group', { name: /^Research ·/ })).queryByText('Research note')).toBeNull()
    act(() => setSidebarAgentHidden({ connectionId: null, profile: 'research' }, true))
    fireEvent.click(screen.getByRole('button', { name: /Hidden agents/ }))
    fireEvent.click(screen.getByRole('button', { name: /^Show: Research/ }))
    expect(screen.getByRole('button', { name: 'Expand: Research' }).getAttribute('aria-expanded')).toBe('false')
  })
  it('offers the fold only on an agent that has chats to fold', () => {
    $profiles.set([
      ...$profiles.get(),
      { name: 'idle', display_name: 'Idle', is_default: false }
    ] as typeof $profiles.value)
    mount()

    const idle = screen.getByRole('group', { name: /^Idle ·/ })

    expect(within(idle).queryByRole('button', { name: /^(Collapse|Expand): Idle$/ })).toBeNull()
    // Research's only chat is pinned, but it lives under the agent and folds with it.
    expect(within(screen.getByRole('group', { name: /^Research ·/ })).getByText('Pinned plan')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Collapse: Research' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Collapse: Hermes' })).toBeTruthy()

    act(() =>
      $sessions.set([...$sessions.get(), makeSessionInfo({ id: 'first', title: 'First chat', profile: 'idle' })])
    )
    expect(within(idle).getByRole('button', { name: 'Collapse: Idle' })).toBeTruthy()
  })
  it('hides an empty Group chats, keeping the first one a click away', async () => {
    $pluginRecords.set({ 'hermes-bots': { id: 'hermes-bots', kind: 'bundled', name: 'Bot Mode', status: 'loaded' } })
    mount()

    // No section, so no "+" of its own: New group chat stands in the Agents header instead.
    expect(screen.queryByText(botsText().roster.groupChats)).toBeNull()
    const newGroupChat = screen.getAllByRole('button', { name: botsText().group.newTitle })
    expect(newGroupChat).toHaveLength(1)

    fireEvent.click(newGroupChat[0]!)
    expect(await screen.findByRole('dialog')).toBeTruthy()
  })

  it('draws the Group chats section once it holds a room, with its own "+"', () => {
    $pluginRecords.set({ 'hermes-bots': { id: 'hermes-bots', kind: 'bundled', name: 'Bot Mode', status: 'loaded' } })
    $groupChats.set({
      Team: {
        engine: 'desktop',
        log: [],
        members: [{ connectionId: 'local', name: 'one' }],
        roomId: 'team',
        watermarks: {}
      }
    })
    mount()

    expect(screen.getByText(botsText().roster.groupChats)).toBeTruthy()
    expect(screen.getByText('Team')).toBeTruthy()
    // One way in, not two: the section's own "+" is the only one on screen.
    expect(screen.getAllByRole('button', { name: botsText().group.newTitle })).toHaveLength(1)
  })
  it('opens the agent canonical chat even while its side chats are collapsed', () => {
    $pluginRecords.set({ 'hermes-bots': { id: 'hermes-bots', kind: 'bundled', name: 'Bot Mode', status: 'loaded' } })
    $sessions.set([
      ...$sessions.get(),
      makeSessionInfo({ id: 'research-side', title: 'Research side', profile: 'research' })
    ])
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Collapse: Research' }))
    const agent = screen.getByRole('button', { name: 'Research' })
    fireEvent.click(agent)
    expect(openRosterBot).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'research', targetProfile: 'research', sourceScoped: false }),
      { label: 'Research' }
    )
    expect(screen.getByRole('button', { name: 'Expand: Research' }).getAttribute('aria-expanded')).toBe('false')
    expect(screen.getByTestId('route').textContent).toBe('')
    act(() => {
      $selectedStoredSessionId.set('canonical-tip')
      $openBotChat.set({
        key: 'legacy::research',
        openedRegistryId: 'canonical-root',
        openedSessionId: 'canonical-tip'
      })
    })
    expect(agent.getAttribute('aria-current')).toBe('page')
    act(() => $selectedStoredSessionId.set('side-chat'))
    expect(agent.hasAttribute('aria-current')).toBe(false)
  })
  it('opens the clicked agent settings, including agents with no chats', async () => {
    mount()
    fireEvent.keyDown(
      within(screen.getByRole('group', { name: /^Research ·/ })).getByRole('button', { name: /^Agent actions:/ }),
      { key: 'Enter' }
    )
    fireEvent.click(await screen.findByRole('menuitem', { name: 'View and manage agent' }))
    await waitFor(() => expect($settingsScopeProfile.get()).toBe('research'))
    await waitFor(() => expect(screen.getByTestId('route').textContent).toBe('?agentProfile=research'))
    expect(openRosterBot).not.toHaveBeenCalled()
  })
  it('rolls back profile browsing without changing conversations, pins or active identity', () => {
    $showAllProfiles.set(false)
    $activeGatewayProfile.set('research')
    $selectedStoredSessionId.set('pinned')
    const sessions = $sessions.get()
    const pins = $pinnedSessionIds.get()
    expect($sessionListProfileScope.get()).toBe(ALL_PROFILES)
    expect($profileScope.get()).toBe('research')
    act(() => setPortalPreferred(false))
    expect($sessionListProfileScope.get()).toBe('research')
    expect($profileScope.get()).toBe('research')
    expect($sessions.get()).toBe(sessions)
    expect($pinnedSessionIds.get()).toBe(pins)
    expect($selectedStoredSessionId.get()).toBe('pinned')
    act(() => setPortalPreferred(true))
    mount()
    fireEvent.click(screen.getAllByText('Pinned plan')[0])
    expect(resume).toHaveBeenCalledWith('pinned', expect.objectContaining({ profile: 'research' }))
    expect($showAllProfiles.get()).toBe(false)
  })

  it('keeps same-named agents on different gateways separate and groups them by gateway', () => {
    $profiles.set([])
    $sessions.set([
      makeSessionInfo({ id: 'alpha', title: 'Alpha chat', profile: 'research', connection_id: 'a' }),
      makeSessionInfo({ id: 'beta', title: 'Beta chat', profile: 'research', connection_id: 'b' }),
      makeSessionInfo({ id: 'orphan', title: 'Unlisted agent chat', profile: 'writer', connection_id: 'a' })
    ])
    $fleetRoster.set({
      sources: [
        { connectionId: 'a', kind: 'remote', label: 'Alpha', reachable: true },
        { connectionId: 'b', kind: 'remote', label: 'Beta', reachable: true }
      ],
      agents: [
        {
          connectionId: 'b',
          connectionKind: 'remote',
          connectionLabel: 'Beta',
          profile: 'research',
          handle: 'research-beta'
        },
        {
          connectionId: 'a',
          connectionKind: 'remote',
          connectionLabel: 'Alpha',
          profile: 'research',
          handle: 'research-alpha'
        }
      ]
    })
    mount()
    const alpha = within(screen.getByRole('group', { name: 'research · Alpha' }))
    const beta = within(screen.getByRole('group', { name: 'research · Beta' }))
    expect(alpha.getByText('Alpha chat')).toBeTruthy()
    expect(alpha.queryByText('Beta chat')).toBeNull()
    expect(beta.getByText('Beta chat')).toBeTruthy()
    expect(screen.getByText('Unlisted agent chat')).toBeTruthy()
  })

  it('retains same-id chats across profiles and gateways, including pinned twins', () => {
    $sessions.set([
      makeSessionInfo({ id: 'same', title: 'Default twin', profile: 'default' }),
      makeSessionInfo({ id: 'same', title: 'Research twin', profile: 'research', pinned: true }),
      makeSessionInfo({ id: 'same', title: 'Remote twin', profile: 'research', connection_id: 'remote', pinned: true })
    ])
    mount()

    for (const title of ['Default twin', 'Research twin', 'Remote twin']) {
      fireEvent.click(screen.getAllByText(title)[0])
    }

    expect(resume.mock.calls.map(([, row]) => [row.profile, row.connection_id])).toEqual([
      ['default', undefined],
      ['research', undefined],
      ['research', 'remote']
    ])
  })

  it('keeps fetched native rows owned by local while the remote replacement is pending', async () => {
    const pending = deferred<sessionsApi.SidebarSessionsResponse>()
    const local = makeSessionInfo({ id: 'cached', title: 'Cached local', profile: 'default' })
    const mutate = vi.spyOn(sessionsApi, 'mutateSessionHttp').mockResolvedValue({})
    let switched = false
    $apiRequestScope.set({ connectionId: 'local', profile: 'default' })
    vi.spyOn(apiClient, 'hermesApi').mockImplementation(request => {
      if (request.path.includes('/api/profiles/sessions/sidebar')) {
        return (
          switched
            ? pending.promise
            : Promise.resolve({
                recents: { sessions: [local] },
                cron: { sessions: [] },
                messaging: { sessions: [] }
              })
        ) as never
      }

      return Promise.resolve([]) as never
    })
    const actions = renderHook(() => useSessionListActions({ profileScope: ALL_PROFILES }))
    await act(async () => {
      await actions.result.current.refreshSessions()
    })
    mount()
    switched = true
    act(() => $apiRequestScope.set({ connectionId: 'remote-b', profile: 'default' }))
    let refresh!: Promise<void>
    act(() => {
      refresh = actions.result.current.refreshSessions()
    })
    fireEvent.click(screen.getByText('Cached local'))
    expect(resume).toHaveBeenCalledWith('cached', expect.objectContaining({ connection_id: 'local' }))
    fireEvent.keyDown(screen.getByRole('button', { name: 'Session actions: Cached local' }), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: /^Pin$/ }))
    await waitFor(() =>
      expect(mutate).toHaveBeenCalledWith(
        'cached',
        'PATCH',
        { pinned: true },
        { connectionId: 'local', profile: 'default' }
      )
    )
    await act(async () => {
      pending.resolve({ recents: { sessions: [] }, cron: { sessions: [] }, messaging: { sessions: [] } })
      await refresh
    })
  })

  it('pages messaging through the real totals writer without sending composite keys as sources', async () => {
    const telegram = makeSessionInfo({ id: 'tg', source: 'telegram', connection_id: 'local' })
    $messagingSessions.set([telegram])
    $messagingTruncated.set(true)
    const request = vi.spyOn(apiClient, 'hermesApi').mockResolvedValue({ sessions: [telegram], total: 160 })
    const actions = renderHook(() => useSessionListActions({ profileScope: ALL_PROFILES }))
    mount({ onLoadMoreMessaging: actions.result.current.loadMoreMessagingForPlatform })

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    await waitFor(() => expect($messagingPlatformTotals.get()).toEqual({ 'all:telegram': 160 }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Load more' }).hasAttribute('disabled')).toBe(false))
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    await waitFor(() =>
      expect(request.mock.calls.filter(([call]) => call.path.includes('/api/profiles/sessions?'))).toHaveLength(2)
    )

    for (const [call] of request.mock.calls.filter(([call]) => call.path.includes('/api/profiles/sessions?'))) {
      expect(new URL(call.path, 'https://example.test').searchParams.get('source')).toBe('telegram')
    }

    await waitFor(() => expect(screen.getByRole('button', { name: 'Load more' }).hasAttribute('disabled')).toBe(false))
    act(() => $messagingPlatformTotals.set({ 'all:telegram': 1 }))
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull()
  })

  it('starts a separate chat from an agent row without opening its canonical chat or settings', () => {
    mount()
    fireEvent.click(
      within(screen.getByRole('group', { name: /^Research ·/ })).getByRole('button', {
        name: 'New chat with this agent: Research'
      })
    )
    expect(newSessionInProfile).toHaveBeenCalledWith('research')
    expect(screen.getByTestId('route').textContent).toBe('')
    expect(openRosterBot).not.toHaveBeenCalled()
  })

  it('offers Unpin under the owning agent and keeps the chat there with the owning profile', async () => {
    const update = vi.spyOn(sessionsApi, 'mutateSessionHttp').mockResolvedValue({})

    try {
      mount()

      const research = screen.getByRole('group', { name: /^Research ·/ })

      fireEvent.keyDown(within(research).getByRole('button', { name: /^Session actions:/ }), { key: 'Enter' })
      fireEvent.click(await screen.findByRole('menuitem', { name: /Unpin/ }))
      expect(screen.getAllByText('Pinned plan')).toHaveLength(1)
      expect(within(research).getByText('Pinned plan')).toBeTruthy()
      expect(screen.queryByRole('region', { name: 'Pinned' })).toBeNull()
      await waitFor(() =>
        expect(update).toHaveBeenCalledWith(
          'pinned',
          'PATCH',
          { pinned: false },
          expect.objectContaining({ profile: 'research' })
        )
      )
    } finally {
      update.mockRestore()
    }
  })

  it('shows last activity under an agent and refreshes age while idle', () => {
    vi.useFakeTimers()
    const now = new Date('2026-11-03T12:00:00Z').getTime()
    vi.setSystemTime(now)

    try {
      $sessions.set([
        makeSessionInfo({
          id: 'recent',
          title: 'Recent work',
          profile: 'research',
          pinned: true,
          started_at: now / 1000 - 3 * 86400,
          last_active: now / 1000 - 5 * 3600
        }),
        makeSessionInfo({
          id: 'older',
          title: 'Older work',
          profile: 'research',
          started_at: now / 1000 - 86400,
          last_active: now / 1000 - 2 * 3600
        })
      ])
      mount()

      const research = screen.getByRole('group', { name: /^Research ·/ })

      expect(within(research).getByText('Recent work')).toBeTruthy()
      expect(within(research).getByText('Older work')).toBeTruthy()
      expect(within(research).getByText('5h')).toBeTruthy()
      expect(within(research).getByText('2h')).toBeTruthy()
      expect(within(research).queryByLabelText('Agents: research')).toBeNull()
      const olderTime = within(research).getByText('Older work').closest('[data-session-key]')?.querySelector('time')
      expect(olderTime?.getAttribute('datetime')).toBe('2026-11-03T10:00:00.000Z')
      act(() => {
        vi.advanceTimersByTime(3600000)
      })
      expect(within(research).getByText('6h')).toBeTruthy()
      expect(within(research).getByText('3h')).toBeTruthy()
    } finally {
      cleanup()
      vi.useRealTimers()
    }
  })

  it('marks only the active gateway and updates its status when the live connection drops', () => {
    $apiRequestScope.set({ connectionId: 'a', profile: 'default' })
    $gatewayState.set('open')
    $connectionsRegistry.set({
      version: 1,
      secureTokenStorage: true,
      primary: 'a',
      connections: [
        {
          id: 'a',
          kind: 'remote',
          label: 'Alpha',
          url: 'https://user:secret@alpha.example:9137/private?token=hidden',
          tokenSet: false,
          tokenPreview: null
        }
      ]
    })
    $fleetRoster.set({
      sources: [
        { connectionId: 'a', kind: 'remote', label: 'Alpha', reachable: true },
        { connectionId: 'b', kind: 'remote', label: 'Beta', reachable: false }
      ],
      agents: [
        { connectionId: 'a', connectionKind: 'remote', connectionLabel: 'Alpha', profile: 'default', handle: 'a' },
        { connectionId: 'b', connectionKind: 'remote', connectionLabel: 'Beta', profile: 'default', handle: 'b' }
      ]
    })
    mount()
    const alpha = window.document.querySelector<HTMLElement>('[data-slot="gateway-heading"][aria-label="Alpha"]')!
    const beta = window.document.querySelector<HTMLElement>('[data-slot="gateway-heading"][aria-label="Beta"]')!
    expect(alpha.textContent).not.toContain('secret')
    expect(alpha.textContent).not.toContain('hidden')
    expect(alpha.getAttribute('aria-current')).toBe('true')
    expect(beta.hasAttribute('aria-current')).toBe(false)
    expect(alpha.querySelector('.portal-status-value')?.textContent).toBe('Connected')
    expect(beta.querySelector('.portal-status-value')?.textContent).toBe('Offline')
    act(() => $gatewayState.set('closed'))
    expect(alpha.querySelector('.portal-status-value')?.textContent).toBe('Offline')
    act(() => $gatewayState.set('connecting'))
    expect(alpha.querySelector('.portal-status-value')?.textContent).toBe('Connecting')
    const alphaToggle = within(alpha).getAllByRole('button', { name: 'Collapse agents for Alpha' })[0]!
    const betaToggle = within(beta).getAllByRole('button', { name: 'Collapse agents for Beta' })[0]!
    fireEvent.click(alphaToggle)
    fireEvent.click(betaToggle)
    expect([alphaToggle, betaToggle].map(toggle => toggle.getAttribute('aria-expanded'))).toEqual(['false', 'false'])
  })

  it('keeps collapsed agents closed when a chat is selected', () => {
    $sessions.set([
      ...$sessions.get(),
      makeSessionInfo({ id: 'research-side', title: 'Research side', profile: 'research' })
    ])
    mount()
    const research = screen.getByRole('button', { name: 'Collapse: Research', expanded: true })
    const defaultAgent = screen.getByRole('button', { name: 'Collapse: Hermes', expanded: true })
    fireEvent.click(research)
    fireEvent.click(screen.getByText('Regular chat'))
    act(() => {
      $selectedStoredSessionId.set('regular')
      $activeGatewayProfile.set('default')
    })
    expect(research.getAttribute('aria-expanded')).toBe('false')
    expect(defaultAgent.getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(research)
    act(() => $selectedStoredSessionId.set('another-chat'))
    expect(research.getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(defaultAgent)
    fireEvent.click(screen.getByText('Pinned plan'))
    act(() => {
      $selectedStoredSessionId.set('pinned')
      $activeGatewayProfile.set('research')
    })
    expect([research, defaultAgent].map(button => button.getAttribute('aria-expanded'))).toEqual(['true', 'false'])
    expect(screen.getAllByText('Pinned plan')).toHaveLength(1)
  })

  function rowTime(title: string) {
    return screen.getByText(title).closest('[data-session-key]')?.querySelector('time')?.dateTime
  }

  it('keeps the reported activity when a matching list row arrives after search', async () => {
    $profiles.set($profiles.get().filter(profile => profile.name === 'default'))
    $sessions.set([])
    const now = Math.floor(Date.now() / 1000)
    const old = now - 30 * 86_400
    const recent = now - 5 * 60

    const request = vi.spyOn(apiClient, 'hermesApi').mockResolvedValue({
      results: [
        { session_id: 'comet', title: 'Comet hit', session_started: old, last_active: recent, snippet: 'comet' }
      ]
    })

    mount()
    searchFor('comet')
    await screen.findByText('Comet hit')
    const expected = new Date(recent * 1000).toISOString()
    expect(rowTime('Comet hit')).toBe(expected)

    const cached = makeSessionInfo({
      id: 'comet',
      title: 'Comet list',
      started_at: old,
      last_active: old,
      message_count: 17
    })

    act(() => $sessions.set([cached]))
    expect(request.mock.calls.filter(([req]) => req.path.startsWith('/api/sessions/search?'))).toHaveLength(1)
    expect(rowTime('Comet list')).toBe(expected)
    fireEvent.click(screen.getByText('Comet list'))
    expect(resume).toHaveBeenCalledWith('comet', expect.objectContaining({ last_active: recent, message_count: 17 }))
    expect(cached.last_active).toBe(old)

    act(() => $sessions.set([{ ...cached, pinned: true }]))
    const pinned = within(screen.getByRole('group', { name: /^Hermes ·/ })).getByText('Comet list')
    expect(pinned.closest('[data-session-key]')?.querySelector('time')?.dateTime).toBe(expected)
    expect(request.mock.calls.filter(([req]) => req.path.startsWith('/api/sessions/search?'))).toHaveLength(1)
  })

  it('advances only the same owner and never promotes the search mapper’s fallback clock', async () => {
    $apiRequestScope.set({ connectionId: 'alpha', profile: 'default' })

    const cached = (id: string, title: string, profile = 'default', connection_id = 'alpha', last_active = 1000) =>
      makeSessionInfo({ id, title, profile, connection_id, started_at: 900, last_active })

    $sessions.set([
      cached('same', 'Comet primary'),
      cached('same', 'Comet profile', 'research'),
      cached('same', 'Comet gateway', 'default', 'beta'),
      cached('bare', 'Comet bare'),
      cached('start', 'Comet start'),
      cached('ahead', 'Comet ahead', 'default', 'alpha', 3000)
    ])
    const hit = { snippet: 'comet', session_started: null }

    const results = [
      { ...hit, session_id: 'same', session_started: 2000, last_active: 2000 },
      { ...hit, session_id: 'bare' },
      { ...hit, session_id: 'start', session_started: 2000, last_active: null },
      { ...hit, session_id: 'ahead', last_active: 2000 },
      { ...hit, session_id: 'marker', title: 'Comet search-only' }
    ]

    vi.spyOn(apiClient, 'hermesApi').mockImplementation(async req => ({
      results: req.profile === 'default' && req.connectionId === 'alpha' ? results : []
    }))
    mount()
    searchFor('comet')
    await screen.findByText('Comet search-only')

    const seconds = (title: string) => Date.parse(rowTime(`Comet ${title}`) ?? '') / 1000
    expect(['profile', 'gateway', 'bare', 'start', 'ahead', 'primary'].map(seconds)).toEqual([
      1000, 1000, 1000, 1000, 3000, 2000
    ])
  })

  it('opens a real cross-gateway search-only result with its immutable tab owner', async () => {
    $apiRequestScope.set({ connectionId: 'local', profile: 'default' })
    $profiles.set([])
    $sessionTiles.set([])
    $fleetRoster.set({
      sources: [{ connectionId: 'remote-b', kind: 'remote', label: 'Beta', reachable: true }],
      agents: [
        {
          connectionId: 'remote-b',
          connectionKind: 'remote',
          connectionLabel: 'Beta',
          profile: 'research',
          handle: 'research'
        }
      ]
    })
    vi.spyOn(apiClient, 'hermesApi').mockResolvedValue({
      results: [
        { session_id: 'search-only-remote', title: 'Remote search result', snippet: 'remote', session_started: 1 }
      ]
    })
    mount()
    searchFor('remote')
    fireEvent.click(await screen.findByText('Remote search result'), { ctrlKey: true })
    expect($sessions.get().some(row => row.id === 'search-only-remote')).toBe(false)
    expect($sessionTiles.get()).toMatchObject([
      {
        storedSessionId: 'search-only-remote',
        ownerRoute: { connectionId: 'remote-b', profile: 'research' },
        workspaceMode: 'sessions'
      }
    ])
  })

  it('answers a search with an agent named by it even when the agent has no chats', async () => {
    vi.spyOn(apiClient, 'hermesApi').mockResolvedValue({ results: [] })
    $profiles.set([
      ...$profiles.get(),
      { name: 'idle', display_name: 'Idle', is_default: false }
    ] as typeof $profiles.value)
    mount()
    searchFor('Idle')

    await waitFor(() => expect(screen.queryByText('Loading…', { selector: '[role=status]' })).toBeNull())
    expect(screen.getByRole('group', { name: /^Idle ·/ })).toBeTruthy()
    expect(screen.queryByText(/No sessions match/)).toBeNull()
  })

  it('holds disclosures open during a search without recording a fold', async () => {
    vi.spyOn(apiClient, 'hermesApi').mockResolvedValue({ results: [] })
    mount()
    searchFor('Pinned')

    const research = screen.getByRole('group', { name: /^Research ·/ })
    const fold = within(research).getByRole('button', { name: 'Collapse: Research' })
    expect(fold.hasAttribute('disabled')).toBe(true)
    fireEvent.click(fold)

    const machine = screen.getAllByRole('button', { name: /^Collapse agents for / })[0]!
    expect(machine.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(machine)
    expect($sidebarAgentExpanded.get()).toEqual({})

    searchFor('')
    expect(screen.queryByRole('region', { name: 'Pinned' })).toBeNull()
    expect(within(screen.getByRole('group', { name: /^Research ·/ })).getByText('Pinned plan')).toBeTruthy()
  })

  it('files a roster agent’s chats, hide and fold under the profile its machine serves', async () => {
    $profiles.set([])
    $sessions.set([
      makeSessionInfo({ id: 'served', title: 'Served chat', profile: 'research', connection_id: 'alpha' })
    ])
    $fleetRoster.set({
      sources: [{ connectionId: 'alpha', kind: 'ssh', label: 'Alpha', reachable: true }],
      agents: [
        {
          connectionId: 'alpha',
          connectionKind: 'ssh',
          connectionLabel: 'Alpha',
          profile: 'default',
          targetProfile: 'research',
          handle: 'default-alpha'
        }
      ]
    })
    mount()

    const agent = window.document.querySelector<HTMLElement>('[data-slot="agent-group"][aria-label="Alpha"]')!
    expect(within(agent).getByText('Served chat')).toBeTruthy()
    expect(window.document.querySelectorAll('[data-slot="agent-group"][aria-label="Alpha"]')).toHaveLength(1)

    fireEvent.click(within(agent).getByRole('button', { name: 'Collapse: Alpha' }))
    expect($sidebarAgentExpanded.get()).toEqual({
      [agentSidebarKey({ connectionId: 'alpha', profile: 'research' })]: false
    })
  })

  it('shows loading rather than no matches while a search is pending', () => {
    vi.spyOn(apiClient, 'hermesApi').mockImplementation(() => new Promise(() => {}))

    try {
      mount()
      searchFor('not loaded yet')
      expect(screen.getByText('Loading…', { selector: '[role=status]' }).getAttribute('role')).toBe('status')
      expect(screen.queryByText(/No sessions match/)).toBeNull()
    } finally {
      vi.restoreAllMocks()
    }
  })

  it('withholds actions for a genuine search-only twin and restores the loaded row when search clears', async () => {
    vi.spyOn(apiClient, 'hermesApi')
      .mockResolvedValueOnce({ results: [] })
      .mockResolvedValue({
        results: [{ session_id: 'regular', title: 'Other owner chat', snippet: 'other', session_started: 1 }]
      })
    mount()
    searchFor('other')
    await screen.findByText('Other owner chat')

    // The research-only hit shares a stored id with the loaded default chat: two real owners, so the
    // bare-id verbs stand down rather than risk mutating the wrong profile's twin.
    expect(screen.queryByRole('button', { name: 'Session actions: Other owner chat' })).toBeNull()
    fireEvent.contextMenu(screen.getByText('Other owner chat'))
    expect(screen.queryByRole('menu')).toBeNull()

    fireEvent.click(screen.getByText('Other owner chat'))
    expect(resume).toHaveBeenCalledWith('regular', expect.objectContaining({ profile: 'research' }))

    searchFor('')
    expect(screen.getByRole('button', { name: 'Session actions: Regular chat' })).toBeTruthy()
  })

  it('treats an untagged ambient row and its `local`-tagged copy as one owner, not a twin', async () => {
    // The loaded list may stamp local as `local` while the search hit arrives bare; the same chat
    // must not look like its own twin and lose its menus (HADESK-608).
    $sessions.set([
      makeSessionInfo({ connection_id: 'local', id: 'ambient-local', profile: 'default', title: 'Ambient local chat' })
    ])
    vi.spyOn(apiClient, 'hermesApi').mockResolvedValue({
      results: [
        {
          profile: 'default',
          session_id: 'ambient-local',
          snippet: 'ambient',
          session_started: 1,
          title: 'Ambient local chat'
        }
      ]
    })
    mount()
    searchFor('ambient')
    await screen.findByText('Ambient local chat')

    // One row: the hit collapses onto the loaded chat despite the two owner spellings.
    expect(screen.getAllByText('Ambient local chat')).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Session actions: Ambient local chat' })).toBeTruthy()
    fireEvent.contextMenu(screen.getByText('Ambient local chat'))
    expect(await screen.findByRole('menu')).toBeTruthy()
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })

    searchFor('')
    expect(screen.getByRole('button', { name: 'Session actions: Ambient local chat' })).toBeTruthy()
  })

  it('still withholds actions when a search hit is a genuine same-ID twin on another machine', async () => {
    $sessions.set([makeSessionInfo({ id: 'twin-chat', profile: 'default', title: 'Twin chat' })])
    $fleetRoster.set({
      primaryConnectionId: 'local',
      sources: [{ connectionId: 'remote-b', kind: 'remote', label: 'Beta', reachable: true }],
      agents: [
        {
          connectionId: 'remote-b',
          connectionKind: 'remote',
          connectionLabel: 'Beta',
          profile: 'research',
          handle: 'research'
        }
      ]
    })
    vi.spyOn(apiClient, 'hermesApi').mockImplementation(async request => ({
      // Only the remote machine has this id; the local scopes see nothing.
      results:
        request.connectionId === 'remote-b'
          ? [{ profile: 'research', session_id: 'twin-chat', snippet: 'twin', session_started: 1, title: 'Twin chat' }]
          : []
    }))
    const { container } = mount()
    searchFor('twin')
    // The loaded row matches instantly; wait for the remote hit to land as the second row.
    await waitFor(() => expect(screen.getAllByText('Twin chat')).toHaveLength(2))

    // The local loaded row and the remote-only hit are different chats that share an id.
    expect(screen.queryAllByRole('button', { name: 'Session actions: Twin chat' })).toHaveLength(0)
    expect(container.querySelectorAll('.portal-session-item[data-actions]')).toHaveLength(0)

    searchFor('')
    expect(screen.getAllByRole('button', { name: 'Session actions: Twin chat' })).toHaveLength(1)
  })

  it('keeps an untagged remote-ambient row distinct from an explicit local hit with the same id', async () => {
    $apiRequestScope.set({ connectionId: 'remote-a', profile: 'default' })
    $sessions.set([makeSessionInfo({ id: 'twin-switch', profile: 'default', title: 'Cross machine chat' })])
    $fleetRoster.set({
      primaryConnectionId: 'remote-a',
      sources: [
        { connectionId: 'remote-a', kind: 'remote', label: 'Alpha', reachable: true },
        { connectionId: 'local', kind: 'local', label: 'This device', reachable: true }
      ],
      agents: [
        {
          connectionId: 'local',
          connectionKind: 'local',
          connectionLabel: 'This device',
          profile: 'default',
          handle: 'default'
        }
      ]
    })
    vi.spyOn(apiClient, 'hermesApi').mockImplementation(async request => ({
      // Only THIS machine has the chat; the remote ambient scopes see nothing.
      results:
        request.connectionId === 'local'
          ? [
              {
                profile: 'default',
                session_id: 'twin-switch',
                snippet: 'twin',
                session_started: 1,
                title: 'Cross machine chat'
              }
            ]
          : []
    }))
    mount()
    searchFor('cross')
    await waitFor(() => expect(screen.getAllByText('Cross machine chat')).toHaveLength(2))

    // The loaded bare row belongs to remote-a; the hit explicitly belongs to local. Same stored id,
    // different machines → both rows stand down, so neither can delete the other's chat.
    expect(screen.queryAllByRole('button', { name: 'Session actions: Cross machine chat' })).toHaveLength(0)
  })

  it('re-derives the twin guard when the ambient request moves in an owner-pinned window', () => {
    // A secondary window pins `owner` from its URL, so the session list identity does not change on
    // a connection switch. The twin guard reads the ambient request and must recompute from it.
    window.history.replaceState({}, '', '/?win=secondary&connectionId=local&profile=default')

    try {
      $apiRequestScope.set({ connectionId: null, profile: 'default' })
      $sessions.set([
        makeSessionInfo({ id: 'ambient-switch', profile: 'default', title: 'Ambient switch' }),
        makeSessionInfo({ connection_id: 'local', id: 'ambient-switch', profile: 'default', title: 'Ambient switch' })
      ])
      mount()
      // Local ambient: the bare row IS the local row, so the pair is one chat and both offer actions.
      expect(screen.getAllByRole('button', { name: 'Session actions: Ambient switch' })).toHaveLength(2)

      act(() => $apiRequestScope.set({ connectionId: 'remote-a', profile: 'default' }))

      // The bare row now answers remote-a; local is a genuine twin → both stand down at once.
      expect(screen.queryAllByRole('button', { name: 'Session actions: Ambient switch' })).toHaveLength(0)
    } finally {
      window.history.replaceState({}, '', '/')
    }
  })

  it('gives an older FTS-only hit its full menu and routes each verb through the serving owner', async () => {
    const branch = vi.fn()
    const archive = vi.fn()
    const remove = vi.fn()
    // The backend names the serving profile on every hit; both scopes answer with the same chat.
    vi.spyOn(apiClient, 'hermesApi').mockResolvedValue({
      results: [
        { session_id: 'older-only', title: 'Older FTS chat', snippet: 'older', session_started: 1, profile: 'research' }
      ]
    })
    mount({ onArchiveSession: archive, onBranchSession: branch, onDeleteSession: remove })
    searchFor('older')
    await screen.findByText('Older FTS chat')

    // One row, not one per requested scope: the backend's profile collapses the duplicate answer.
    expect(screen.getAllByText('Older FTS chat')).toHaveLength(1)
    expect($sessions.get().some(row => row.id === 'older-only')).toBe(false)

    const trigger = screen.getByRole('button', { name: 'Session actions: Older FTS chat' })
    fireEvent.keyDown(trigger, { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Branch' }))
    expect(branch).toHaveBeenCalledWith(
      'older-only',
      'research',
      expect.objectContaining({ id: 'older-only', profile: 'research' })
    )

    fireEvent.keyDown(trigger, { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Archive' }))
    expect(archive).toHaveBeenCalledWith('older-only', expect.objectContaining({ profile: 'research' }))

    // Delete keeps its explicit confirm; answering it removes the hit's own owner.
    const confirm = vi.spyOn(confirmStore, 'confirm').mockImplementation(async request => {
      await request.onConfirm?.()

      return true
    })
    fireEvent.keyDown(trigger, { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }))
    await waitFor(() =>
      expect(remove).toHaveBeenCalledWith('older-only', expect.objectContaining({ profile: 'research' }))
    )
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Delete session?' }))
  })

  it('keeps a newly pinned search result visible after clearing search, before the list refreshes', async () => {
    vi.spyOn(apiClient, 'hermesApi')
      .mockResolvedValueOnce({ results: [] })
      .mockResolvedValue({
        results: [{ session_id: 'older', title: 'Older plan', snippet: 'older', session_started: 1 }]
      })
    let resolve!: (value: unknown) => void
    vi.spyOn(sessionsApi, 'mutateSessionHttp').mockImplementation(
      () =>
        new Promise(done => {
          resolve = done
        })
    )

    try {
      mount()
      searchFor('older')
      await screen.findByText('Older plan')

      const research = screen.getByRole('group', { name: /^Research ·/ })

      fireEvent.keyDown(within(research).getByRole('button', { name: /^Session actions:/ }), { key: 'Enter' })
      fireEvent.click(await screen.findByRole('menuitem', { name: /^Pin$/ }))
      // The search row stays under its agent as the optimistic pin lands.
      expect(screen.getAllByText('Older plan')).toHaveLength(1)
      searchFor('')
      // Clearing the search keeps the new pin under its agent, without a Pinned section.
      expect(screen.getAllByText('Older plan')).toHaveLength(1)
      expect(screen.queryByRole('region', { name: 'Pinned' })).toBeNull()
      expect(within(screen.getByRole('group', { name: /^Research ·/ })).getByText('Older plan')).toBeTruthy()
      await act(async () => {
        resolve({ ok: true })
      })
      act(() =>
        $sessions.set([
          ...$sessions.get(),
          makeSessionInfo({ id: 'older', title: 'Older plan', profile: 'research', pinned: true })
        ])
      )
      expect(screen.getAllByText('Older plan')).toHaveLength(1)
      expect(within(screen.getByRole('group', { name: /^Research ·/ })).getByText('Older plan')).toBeTruthy()
    } finally {
      vi.restoreAllMocks()
    }
  })

  it('leads each agent with its pinned chats and keeps them out of the fold cap', () => {
    $sessions.set([
      ...Array.from({ length: 4 }, (_, index) =>
        makeSessionInfo({
          id: `pin-${index}`,
          title: `Pinned ${index}`,
          profile: 'default',
          pinned: true,
          last_active: 900 - index
        })
      ),
      ...Array.from({ length: 5 }, (_, index) =>
        makeSessionInfo({ id: `chat-${index}`, title: `Recent ${index}`, profile: 'default', last_active: 500 - index })
      )
    ])
    vi.spyOn(apiClient, 'hermesApi').mockResolvedValue({ results: [] })
    mount()

    const agentEl = screen.getByRole('group', { name: /^Hermes ·/ })
    const agent = within(agentEl)
    const rowTitles = () =>
      [...agentEl.querySelectorAll('[data-session-key] .portal-session-title')].map(node => node.textContent)

    expect(screen.queryByRole('region', { name: 'Pinned' })).toBeNull()
    expect(agent.getAllByText(/^Pinned \d$/)).toHaveLength(4)
    expect(agent.getAllByRole('img', { name: 'Pinned' })).toHaveLength(4)
    expect(agentEl.querySelectorAll('.portal-pinned-icon')).toHaveLength(4)
    const firstTitle = agentEl.querySelector('[data-session-key] .portal-session-title')!
    expect(firstTitle.firstElementChild?.classList.contains('portal-pinned-icon')).toBe(true)
    expect(firstTitle.textContent).toBe('Pinned 0')
    expect(agent.getAllByText(/^Recent \d$/)).toHaveLength(5)
    expect(agent.getByText('9 chats')).toBeTruthy()
    expect(rowTitles()).toEqual([
      'Pinned 0',
      'Pinned 1',
      'Pinned 2',
      'Pinned 3',
      'Recent 0',
      'Recent 1',
      'Recent 2',
      'Recent 3',
      'Recent 4'
    ])

    // Show less keeps every pinned chat visible and folds only the unpinned chats to the cap.
    fireEvent.click(agent.getByRole('button', { name: 'Show less' }))
    expect(agent.getAllByText(/^Pinned \d$/)).toHaveLength(4)
    expect(agent.getAllByText(/^Recent \d$/)).toHaveLength(AGENT_CHAT_CAP)
    expect(rowTitles()).toEqual(['Pinned 0', 'Pinned 1', 'Pinned 2', 'Pinned 3', 'Recent 0', 'Recent 1', 'Recent 2'])

    // Search lists a matching pinned chat once, under its agent.
    searchFor('Pinned 2')
    expect(screen.getAllByText('Pinned 2')).toHaveLength(1)
    expect(agent.getByText('Pinned 2')).toBeTruthy()
    fireEvent.click(agent.getByText('Pinned 2'))
    expect(resume).toHaveBeenCalledWith('pin-2', expect.objectContaining({ profile: 'default' }))
    searchFor('')
    expect(agent.getAllByText(/^Pinned \d$/)).toHaveLength(4)
  })

  it('keeps routine runs out of the resting agent chats, while pinned and search still reach them', () => {
    $sessions.set([
      makeSessionInfo({ id: 'human-newer', title: 'Human newer', profile: 'default', last_active: 500 }),
      makeSessionInfo({ id: 'human-older', title: 'Human older', profile: 'default', last_active: 400 })
    ])
    $cronSessions.set([
      ...Array.from({ length: AGENT_CHAT_CAP + 1 }, (_, index) =>
        makeSessionInfo({
          id: `filler-run-${index}`,
          title: `Routine filler ${index}`,
          profile: 'default',
          source: 'cron',
          last_active: 200 + index
        })
      ),
      makeSessionInfo({
        id: 'silent-run',
        title: 'Silent routine run',
        profile: 'default',
        source: 'cron',
        last_active: 300
      }),
      makeSessionInfo({
        id: 'pinned-run',
        title: 'Pinned routine run',
        profile: 'default',
        source: 'cron',
        pinned: true,
        last_active: 301
      })
    ])
    vi.spyOn(apiClient, 'hermesApi').mockResolvedValue({ results: [] })
    mount()

    const agentEl = screen.getByRole('group', { name: /^Hermes ·/ })
    const agent = within(agentEl)

    // Unpinned routine runs neither render nor spend the agent's rows; the pinned one leads it.
    expect(agent.queryAllByText(/^Routine filler \d+$/)).toHaveLength(0)
    expect(agent.queryByText('Silent routine run')).toBeNull()
    expect(agent.getByText('Pinned routine run')).toBeTruthy()
    expect(agent.getByText('Human newer')).toBeTruthy()
    expect(agent.getByText('Human older')).toBeTruthy()
    expect(agent.getByText('3 chats')).toBeTruthy()
    expect(agent.queryByRole('button', { name: /Show more/ })).toBeNull()
    expect(
      [...agentEl.querySelectorAll('[data-session-key] .portal-session-title')].map(node => node.textContent)
    ).toEqual(['Pinned routine run', 'Human newer', 'Human older'])

    // The pinned run opens, and search still finds an unpinned run explicitly.
    fireEvent.click(agent.getByText('Pinned routine run'))
    expect(resume).toHaveBeenCalledWith('pinned-run', expect.objectContaining({ source: 'cron' }))

    searchFor('Silent routine run')
    fireEvent.click(agent.getByText('Silent routine run'))
    expect(resume).toHaveBeenCalledWith('silent-run', expect.objectContaining({ source: 'cron' }))
  })

  it('keeps the Archived filter listing archived chats', () => {
    $sidebarShowArchived.set(true)
    $archivedSessions.set([
      makeSessionInfo({
        id: 'archived-chat',
        title: 'Archived chat',
        profile: 'default',
        archived: true,
        last_active: 100
      })
    ])
    // The background archive reload never resolves, so the seeded rows are what renders.
    vi.spyOn(apiClient, 'hermesApi').mockImplementation(() => new Promise<never>(() => {}))
    mount()

    const agent = within(screen.getByRole('group', { name: /^Hermes ·/ }))
    expect(agent.getByText('Archived chat')).toBeTruthy()
  })

  it('returns an unpinned chat to its agent in recency order, without a pin mark', async () => {
    vi.spyOn(sessionsApi, 'mutateSessionHttp').mockResolvedValue({})
    $sessions.set([
      makeSessionInfo({ id: 'newest', title: 'Newest', profile: 'research', last_active: 400 }),
      makeSessionInfo({ id: 'pin-newer', title: 'Pinned newer', profile: 'research', last_active: 300, pinned: true }),
      makeSessionInfo({ id: 'pin-older', title: 'Pinned older', profile: 'research', last_active: 200, pinned: true }),
      makeSessionInfo({ id: 'oldest', title: 'Oldest', profile: 'research', last_active: 100 })
    ])
    mount()

    const agentEl = screen.getByRole('group', { name: /^Research ·/ })
    const agent = within(agentEl)
    const titles = () =>
      [...agentEl.querySelectorAll('[data-session-key] .portal-session-title')].map(row => row.textContent)

    // Pinned chats lead the agent's list; the unpinned chats follow in recency order.
    expect(titles()).toEqual(['Pinned newer', 'Pinned older', 'Newest', 'Oldest'])
    expect(agent.getAllByRole('img', { name: 'Pinned' })).toHaveLength(2)
    expect(agentEl.querySelectorAll('.portal-pinned-icon')).toHaveLength(2)

    fireEvent.keyDown(agent.getByRole('button', { name: 'Session actions: Pinned older' }), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: /Unpin/ }))

    // Unpinned, it joins the unpinned run at its recency place and loses its pin mark.
    expect(titles()).toEqual(['Pinned newer', 'Newest', 'Pinned older', 'Oldest'])
    expect(agent.getAllByRole('img', { name: 'Pinned' })).toHaveLength(1)
    expect(agentEl.querySelectorAll('.portal-pinned-icon')).toHaveLength(1)
  })

  it('marks only chats with live status, so settled rows carry no dot', () => {
    $sessions.set([
      makeSessionInfo({ id: 'pinned', title: 'Pinned plan', profile: 'research', pinned: true, unread: true }),
      makeSessionInfo({ id: 'regular', title: 'Regular chat', profile: 'default' }),
      makeSessionInfo({ id: 'busy', title: 'Research note', profile: 'research', unread: true })
    ])
    mount()

    const row = (group: RegExp, title: string) =>
      within(screen.getByRole('group', { name: group }))
        .getByText(title)
        .closest<HTMLElement>('[data-session-key]')!

    const unreadRow = row(/^Research ·/, 'Research note')
    const regularRow = row(/^Hermes ·/, 'Regular chat')

    // HADESK-284: glyphs are decorative (`aria-hidden`) and the row's accessible name carries the state.
    expect(within(unreadRow).getByRole('button', { name: 'Research note, Finished — unread' })).toBeTruthy()
    expect(unreadRow.querySelector('[data-slot="session-status"]')?.getAttribute('data-state')).toBe('unread')
    expect(unreadRow.querySelector('[data-slot="session-status"]')?.getAttribute('aria-hidden')).toBe('true')
    expect(within(regularRow).getByRole('button', { name: 'Regular chat' })).toBeTruthy()
    expect(regularRow.querySelector('[data-slot="session-status"]')?.getAttribute('data-state')).toBe('idle')
    expect(within(unreadRow).queryByRole('status')).toBeNull()
  })

  it('walks sidebar rows with arrow, Home and End keys', () => {
    const view = mount()
    const rows = [
      ...view.container.querySelectorAll<HTMLElement>('.portal-sidebar-sections [data-slot="row-button"]')
    ].filter(row => !row.closest('[hidden], [inert]'))
    const first = rows[1]!
    const second = rows[2]!

    first.focus()
    fireEvent.keyDown(first, { key: 'ArrowDown' })
    expect(window.document.activeElement).toBe(second)
    fireEvent.keyDown(second, { key: 'ArrowUp' })
    expect(window.document.activeElement).toBe(first)
    fireEvent.keyDown(first, { key: 'End' })
    expect(window.document.activeElement).not.toBe(first)
    fireEvent.keyDown(window.document.activeElement!, { key: 'Home' })
    expect(window.document.activeElement).toBe(rows[0])
  })

  it('HADESK-439: never flashes session skeletons when a filter narrows an already-populated list while revalidating', () => {
    $sessionsLoading.set(true)
    $sidebarStatusFilter.set(['needs-input'])

    try {
      const view = mount()
      expect(view.container.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(0)
    } finally {
      $sidebarStatusFilter.set([])
      $sessionsLoading.set(false)
    }
  })

  it('HADESK-439: never renders session skeletons beneath search results while the unarchived pool is empty and loading', async () => {
    $sessions.set([])
    $cronSessions.set([])
    $messagingSessions.set([])
    $sessionsLoading.set(true)
    const apiSpy = vi.spyOn(apiClient, 'hermesApi').mockResolvedValue({
      results: [
        {
          last_active: 1000,
          message_count: 2,
          profile: 'default',
          session_id: 'search-hit-1',
          source: 'desktop',
          started_at: 900,
          title: 'Search match'
        }
      ]
    })

    try {
      const view = mount()
      searchFor('Search match')
      await waitFor(() => expect(screen.getAllByText('Search match').length).toBeGreaterThan(0))
      expect(view.container.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(0)
    } finally {
      apiSpy.mockRestore()
      $sessionsLoading.set(false)
    }
  })

  it('keeps all three baseline chats visible beside an open provisional draft with no Show more button', () => {
    $profiles.set([{ is_default: true, name: 'default' }] as typeof $profiles.value)
    $sessions.set([
      makeSessionInfo({ id: 'chat-3', last_active: 300, profile: 'default', title: 'Chat three' }),
      makeSessionInfo({ id: 'chat-2', last_active: 200, profile: 'default', title: 'Chat two' }),
      makeSessionInfo({ id: 'chat-1', last_active: 100, profile: 'default', title: 'Chat one' })
    ])
    $freshDraftReady.set(true)

    let view: ReturnType<typeof mount> | undefined

    try {
      view = mount()

      expect(view.container.querySelectorAll('.portal-session-row[data-provisional="true"]')).toHaveLength(1)
      expect(screen.getByText('Chat three')).toBeTruthy()
      expect(screen.getByText('Chat two')).toBeTruthy()
      expect(screen.getByText('Chat one')).toBeTruthy()
      expect(screen.queryByRole('button', { name: /Show more/ })).toBeNull()
    } finally {
      view?.unmount()
      $freshDraftReady.set(false)
    }
  })

  it('starts auto-expanded beside an open provisional draft, and Show more still snaps hidden chats', () => {
    $profiles.set([{ is_default: true, name: 'default' }] as typeof $profiles.value)
    $sessions.set(
      Array.from({ length: AGENT_CHAT_CAP + 12 }, (_, index) =>
        makeSessionInfo({
          id: `stored-${index}`,
          last_active: 1000 - index,
          profile: 'default',
          title: `Stored chat ${index}`
        })
      )
    )
    $freshDraftReady.set(true)

    let view: ReturnType<typeof mount> | undefined

    try {
      view = mount()

      // Auto-expanded: the provisional draft plus every loaded stored chat is visible.
      expect(view.container.querySelectorAll('.portal-session-row[data-provisional="true"]')).toHaveLength(1)
      expect(screen.getAllByText(/^Stored chat \d+$/)).toHaveLength(AGENT_CHAT_CAP + 12)
      expect(screen.queryByRole('button', { name: /Show more/ })).toBeNull()

      // Collapsing and expanding again snaps the 12 hidden chats in one step.
      fireEvent.click(screen.getByRole('button', { name: 'Show less' }))
      expect(screen.getAllByText(/^Stored chat \d+$/)).toHaveLength(AGENT_CHAT_CAP)
      fireEvent.click(screen.getByRole('button', { name: /Show more/ }))

      expect(screen.getAllByText(/^Stored chat \d+$/)).toHaveLength(AGENT_CHAT_CAP + 12)
      expect(screen.queryByRole('button', { name: /Show more/ })).toBeNull()
    } finally {
      view?.unmount()
      $freshDraftReady.set(false)
    }
  })

  describe('Chats per-agent scope', () => {
    const alphaResearch = agentSidebarKey({ connectionId: 'alpha', profile: 'research' })
    const localDefault = agentSidebarKey({ connectionId: null, profile: 'default' })

    function setMachineFixture() {
      $fleetRoster.set({
        sources: [
          { connectionId: 'alpha', kind: 'remote', label: 'Alpha', reachable: true },
          { connectionId: 'beta', kind: 'remote', label: 'Beta', reachable: true }
        ],
        agents: [
          {
            connectionId: 'alpha',
            connectionKind: 'remote',
            connectionLabel: 'Alpha',
            profile: 'research',
            handle: 'alpha::research'
          },
          {
            connectionId: 'beta',
            connectionKind: 'remote',
            connectionLabel: 'Beta',
            profile: 'research',
            handle: 'beta::research'
          }
        ]
      } as NonNullable<typeof $fleetRoster.value>)
      $sessions.set([
        makeSessionInfo({ id: 'pinned-local', title: 'Pinned local', profile: 'research', pinned: true }),
        makeSessionInfo({ id: 'pinned-default', title: 'Pinned default', profile: 'default', pinned: true }),
        makeSessionInfo({
          id: 'pinned-alpha',
          title: 'Pinned alpha',
          profile: 'research',
          connection_id: 'alpha',
          pinned: true
        }),
        makeSessionInfo({
          id: 'pinned-beta',
          title: 'Pinned beta',
          profile: 'research',
          connection_id: 'beta',
          pinned: true
        }),
        makeSessionInfo({ id: 'regular', title: 'Regular chat', profile: 'default' }),
        makeSessionInfo({
          id: 'alpha-note',
          title: 'Alpha note',
          profile: 'research',
          connection_id: 'alpha'
        }),
        makeSessionInfo({
          id: 'beta-note',
          title: 'Beta note',
          profile: 'research',
          connection_id: 'beta'
        }),
        makeSessionInfo({ id: 'local-note', title: 'Local research note', profile: 'research' })
      ])
    }

    function gatewayHeadings(view: ReturnType<typeof mount>) {
      return [...view.container.querySelectorAll<HTMLElement>('[data-slot="gateway-heading"]')].map(element =>
        element.getAttribute('aria-label')
      )
    }

    function agentGroups(view: ReturnType<typeof mount>) {
      return [...view.container.querySelectorAll<HTMLElement>('[data-slot="agent-group"]')].map(element =>
        element.getAttribute('aria-label')
      )
    }

    it('shows only the scoped agent, its device, sessions and pins in All-agents overviews too', () => {
      setMachineFixture()
      $portalChatScope.set(alphaResearch)
      const view = mount()

      expect(gatewayHeadings(view)).toEqual(['Alpha'])
      expect(agentGroups(view)).toEqual(['research · Alpha'])
      expect(screen.getByRole('button', { name: 'Chats from: research · Alpha' })).toBeTruthy()
      expect(screen.queryByRole('region', { name: 'Pinned' })).toBeNull()
      const pinnedAlpha = within(screen.getByRole('group', { name: 'research · Alpha' }))
      expect(pinnedAlpha.getByText('Pinned alpha')).toBeTruthy()
      expect(screen.queryByText('Pinned local')).toBeNull()
      expect(screen.queryByText('Pinned beta')).toBeNull()
      expect(screen.queryByText('Pinned default')).toBeNull()
      expect(screen.getByText('Alpha note')).toBeTruthy()
      expect(screen.queryByText('Beta note')).toBeNull()
      expect(screen.queryByText('Local research note')).toBeNull()
      expect(screen.queryByText('Regular chat')).toBeNull()

      act(() => $portalChatScope.set('all'))
      expect(gatewayHeadings(view)).toHaveLength(3)
      expect(new Set(gatewayHeadings(view))).toEqual(new Set(['Alpha', 'Beta', 'Hermes host']))
      expect(agentGroups(view)).toHaveLength(4)
      for (const title of ['Pinned local', 'Pinned default', 'Pinned alpha', 'Pinned beta']) {
        expect(screen.getByText(title)).toBeTruthy()
      }
      expect(screen.getByText('Regular chat')).toBeTruthy()
      expect(screen.getByText('Beta note')).toBeTruthy()
      expect(screen.getByText('Local research note')).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Chats from: All agents' })).toBeTruthy()
    })

    it('falls back to the focused chat’s agent on first run, and to All agents when no chat is focused', () => {
      setMachineFixture()
      $portalChatScope.set(null)
      const unfocused = renderUnfocused()
      expect(gatewayHeadings(unfocused)).toHaveLength(3)
      expect(screen.getByRole('button', { name: 'Chats from: All agents' })).toBeTruthy()
      unfocused.unmount()

      $selectedStoredSessionId.set('alpha-note')
      $portalChatScope.set(null)
      const focused = mount()
      expect(gatewayHeadings(focused)).toEqual(['Alpha'])
      expect(agentGroups(focused)).toEqual(['research · Alpha'])
      expect(screen.getByRole('button', { name: 'Chats from: research · Alpha' })).toBeTruthy()
    })

    it('remembers the chosen scope over the focused chat and recovers from a stale stored scope', () => {
      setMachineFixture()
      $selectedStoredSessionId.set('alpha-note')
      $portalChatScope.set(localDefault)
      const remembered = mount()
      expect(gatewayHeadings(remembered)).toEqual(['Hermes host'])
      expect(agentGroups(remembered).every(label => label?.startsWith('Hermes ·'))).toBe(true)
      expect(screen.getByText('Pinned default')).toBeTruthy()
      expect(screen.queryByText('Pinned local')).toBeNull()
      expect(screen.queryByText('Alpha note')).toBeNull()
      remembered.unmount()

      $portalChatScope.set(JSON.stringify(['removed-machine', 'research']))
      const stale = mount()
      expect(gatewayHeadings(stale)).toEqual(['Alpha'])
      expect(screen.getByRole('button', { name: 'Chats from: research · Alpha' })).toBeTruthy()
    })

    it('searches every agent regardless of scope, then returns to the scoped view when cleared', async () => {
      vi.spyOn(apiClient, 'hermesApi').mockResolvedValue({ results: [] })
      setMachineFixture()
      $portalChatScope.set(localDefault)
      const view = mount()
      expect(gatewayHeadings(view)).toEqual(['Hermes host'])
      expect(screen.queryByText('Pinned alpha')).toBeNull()

      searchFor('Pinned alpha')
      await waitFor(() => expect(screen.getByText('Pinned alpha')).toBeTruthy())
      expect(agentGroups(view)).toContain('research · Alpha')

      searchFor('')
      expect(gatewayHeadings(view)).toEqual(['Hermes host'])
      expect(screen.queryByText('Pinned alpha')).toBeNull()
    })

    it('filters Group chats by selected agent/device membership', () => {
      $pluginRecords.set({ 'hermes-bots': { id: 'hermes-bots', kind: 'bundled', name: 'Bot Mode', status: 'loaded' } })
      $groupChats.set({
        'Alpha team': {
          engine: 'desktop',
          log: [],
          members: [{ connectionId: 'alpha', name: 'research', sourceScoped: true }],
          roomId: 'alpha-team',
          watermarks: {}
        },
        'Beta team': {
          engine: 'desktop',
          log: [],
          members: [{ connectionId: 'beta', name: 'research', sourceScoped: true }],
          roomId: 'beta-team',
          watermarks: {}
        },
        'Local team': {
          engine: 'desktop',
          log: [],
          members: [{ connectionId: 'local', name: 'default' }],
          roomId: 'local-team',
          watermarks: {}
        }
      })
      setMachineFixture()
      $portalChatScope.set(alphaResearch)
      const view = mount()

      expect(gatewayHeadings(view)).toEqual(['Alpha'])
      expect(screen.getByText(botsText().roster.groupChats)).toBeTruthy()
      expect(screen.getByRole('button', { name: /Alpha team/ })).toBeTruthy()
      expect(screen.queryByRole('button', { name: /Beta team/ })).toBeNull()
      expect(screen.queryByRole('button', { name: /Local team/ })).toBeNull()

      act(() => $portalChatScope.set(deviceScopeKey('beta')))
      expect(screen.getByRole('button', { name: /Beta team/ })).toBeTruthy()
      expect(screen.queryByRole('button', { name: /Alpha team/ })).toBeNull()
      expect(screen.queryByRole('button', { name: /Local team/ })).toBeNull()

      act(() => $portalChatScope.set('all'))
      expect(screen.getByRole('button', { name: /Alpha team/ })).toBeTruthy()
      expect(screen.getByRole('button', { name: /Beta team/ })).toBeTruthy()
      expect(screen.getByRole('button', { name: /Local team/ })).toBeTruthy()
    })

    it('hides pinned chats and Group chats when the selected scope has no matching members', () => {
      $pluginRecords.set({ 'hermes-bots': { id: 'hermes-bots', kind: 'bundled', name: 'Bot Mode', status: 'loaded' } })
      $groupChats.set({
        'Beta team': {
          engine: 'desktop',
          log: [],
          members: [{ connectionId: 'beta', name: 'research', sourceScoped: true }],
          roomId: 'beta-team',
          watermarks: {}
        }
      })
      setMachineFixture()
      $sessions.set($sessions.get().filter(row => !row.pinned))
      $portalChatScope.set(alphaResearch)
      mount()

      expect(screen.queryByRole('region', { name: 'Pinned' })).toBeNull()
      expect(screen.queryByText(/^Pinned /)).toBeNull()
      expect(screen.queryByText(botsText().roster.groupChats)).toBeNull()
      expect(screen.queryByRole('button', { name: /Beta team/ })).toBeNull()
    })

    it('auto-drills a restored agent scope to that agent’s sessions', async () => {
      setMachineFixture()
      $portalChatScope.set(alphaResearch)
      mount({ drillDown: true })

      await waitFor(() => expect(screen.getByText('Alpha note')).toBeTruthy())
      expect(screen.getByRole('button', { name: 'Back to agents' })).toBeTruthy()
      expect(screen.queryByText('Beta note')).toBeNull()
      expect(screen.queryByText('Regular chat')).toBeNull()
    })

    it('auto-drills a restored device scope to that device’s agent list', async () => {
      setMachineFixture()
      $portalChatScope.set(deviceScopeKey('alpha'))
      const view = mount({ drillDown: true })

      await waitFor(() => expect(screen.getByRole('button', { name: 'Back to devices' })).toBeTruthy())
      expect(screen.getByRole('button', { name: 'Chats from: Alpha' })).toBeTruthy()
      expect(screen.queryByText('Alpha note')).toBeNull()
      expect(agentGroups(view)).toEqual(['research · Alpha'])
      expect(screen.queryByText('Pinned beta')).toBeNull()
      expect(screen.queryByText('Pinned local')).toBeNull()
    })
  })

  function renderUnfocused() {
    return mount()
  }
})
