/**
 * Workspaces' global data cache. Like Chats' sidebar session store, the loaded
 * Workspaces list and its dedicated member-session page survive route
 * mount/unmount so returning to the page paints immediately instead of
 * refetching. The cache is invalidated/refreshed when the underlying data may
 * have changed:
 *  - explicit mutations call loadWorkspaceList / refreshWorkspaceSessions
 *  - projects.changed (the shared projects.db includes workspaces) refreshes the list
 *  - sessions.changed refreshes the member-session page
 *  - gateway activation / connection-profile scope changes mark the cache stale
 *  - target changes (a device/profile/install-id appearing) re-fetch on read
 */
import { atom } from 'nanostores'

import { $apiRequestScope } from '@/api/client'
import { sessionRowKey } from '@/app/chat/sidebar/simplified-session-identity'
import { listAllProfileSessions, type SessionInfo } from '@/hermes'
import { requestGatewayForAgent } from '@/store/gateway'
import { $gatewayActivationEpoch } from '@/store/gateway-activation-epoch'
import { $projectsChangeTick, $sessionsChangeTick } from '@/store/live-sync'

import { mergeWorkspaceEntries, type WorkspaceEntry, type WorkspaceListTarget, type WorkspaceWire } from './model'

export const $workspaceEntries = atom<readonly WorkspaceEntry[]>([])
export const $workspaceErrors = atom<readonly string[]>([])
export const $workspaceListLoading = atom(false)
export const $workspaceListLoaded = atom(false)

export const $workspaceFetchedSessions = atom<readonly SessionInfo[]>([])
export const $workspaceKnownSessions = atom<readonly SessionInfo[]>([])

const WORKSPACE_SESSIONS_PAGE_LIMIT = 500
const WORKSPACE_SESSION_EXCLUDED_SOURCES = ['acp', 'cron', 'kanban', 'oneshot', 'subagent', 'tool']
const EVENT_REFRESH_COALESCE_MS = 800

let currentTargets: WorkspaceListTarget[] | null = null
let currentTargetSignature: string | null = null
let listStale = true
let listInvalidationEpoch = 0
let listRequestSequence = 0
let listRequest: Promise<void> | null = null
let listRequestSignature: string | null = null

let sessionsLoaded = false
let sessionsStale = true
let sessionsRequestSequence = 0
let sessionsRequest: Promise<void> | null = null

let refreshTimer: ReturnType<typeof setTimeout> | null = null

export function workspaceTargetSignature(targets: readonly WorkspaceListTarget[]): string {
  return JSON.stringify(
    targets.map(target => [
      target.ownerKey,
      target.connectionKey,
      target.installId,
      target.connectionId,
      target.profile,
      target.deviceLabel
    ])
  )
}

/** Fetch from every device/profile target; cached entries stay visible while a refresh is in flight. */
export function loadWorkspaceList(
  targets: readonly WorkspaceListTarget[],
  { force = false }: { force?: boolean } = {}
): Promise<void> {
  currentTargets = [...targets]
  const signature = workspaceTargetSignature(targets)

  if (!force && signature === currentTargetSignature && $workspaceListLoaded.get() && !listStale) {
    return listRequest ?? Promise.resolve()
  }

  if (listRequest && listRequestSignature === signature && !force) {
    return listRequest
  }

  const sequence = ++listRequestSequence
  const scopeChanged = signature !== currentTargetSignature
  const invalidationAtStart = listInvalidationEpoch

  listRequestSignature = signature
  currentTargetSignature = signature
  listStale = false
  if (!$workspaceListLoaded.get() || scopeChanged) {
    $workspaceListLoading.set(true)
  }

  const request = (async () => {
    const settled = await Promise.allSettled(
      targets.map(async target => {
        const response = await requestGatewayForAgent<{ workspaces?: WorkspaceWire[] }>(
          target.connectionId,
          target.profile,
          'workspaces.list',
          { profile: target.profile },
          15_000
        )
        return response.workspaces ?? []
      })
    )

    if (sequence !== listRequestSequence) {
      return
    }

    const results: (WorkspaceWire[] | undefined)[] = []
    const failures: string[] = []

    settled.forEach((result, index) => {
      if (result.status === 'fulfilled') {
        results[index] = result.value
      } else {
        const target = targets[index]
        const message = result.reason instanceof Error ? result.reason.message : String(result.reason)
        failures.push(`${target.deviceLabel}: ${message}`)
      }
    })

    $workspaceEntries.set(mergeWorkspaceEntries(targets, results))
    $workspaceErrors.set(failures)
    $workspaceListLoaded.set(true)
    // Keep a failed refresh retryable on the next open/action while still
    // painting the last good entries we already have. An invalidation that
    // landed during the request must not be cleared by this older response.
    listStale = failures.length > 0 || invalidationAtStart !== listInvalidationEpoch
  })()

  listRequest = request

  return request.finally(() => {
    if (sequence === listRequestSequence) {
      listRequest = null
      $workspaceListLoading.set(false)
    }
  })
}

/** Read through the cache: only fetch when no cache exists, the targets changed,
 *  or an invalidation marked the cached list stale. */
export function ensureWorkspaceList(targets: readonly WorkspaceListTarget[]): Promise<void> {
  currentTargets = [...targets]
  const signature = workspaceTargetSignature(targets)

  if (signature === currentTargetSignature && $workspaceListLoaded.get() && !listStale) {
    return listRequest ?? Promise.resolve()
  }

  return loadWorkspaceList(targets, {
    force: signature !== currentTargetSignature || listStale || !$workspaceListLoaded.get()
  })
}

export function invalidateWorkspaceList({ refresh = true }: { refresh?: boolean } = {}): void {
  listInvalidationEpoch += 1
  listStale = true
  if (refresh) {
    scheduleEventRefresh()
  }
}

export function setWorkspaceErrors(errors: readonly string[]): void {
  $workspaceErrors.set(errors)
}

export function rememberWorkspaceSessionRow(row: SessionInfo): void {
  const key = sessionRowKey(row)

  $workspaceKnownSessions.set([
    ...$workspaceKnownSessions.get().filter(existing => sessionRowKey(existing) !== key),
    row
  ])
}

/** Fetch the dedicated 500-row sessions page used to resolve workspace chat members. */
export function refreshWorkspaceSessions(): Promise<void> {
  const sequence = ++sessionsRequestSequence
  sessionsStale = false

  const request = (async () => {
    try {
      const result = await listAllProfileSessions(WORKSPACE_SESSIONS_PAGE_LIMIT, 0, 'exclude', 'recent', 'all', {
        excludeSources: WORKSPACE_SESSION_EXCLUDED_SOURCES
      })

      if (sequence === sessionsRequestSequence) {
        $workspaceFetchedSessions.set(result?.sessions ?? [])
        sessionsLoaded = true
      }
    } catch {
      // Keep the last good page; known and live rows still resolve members.
      sessionsStale = true
    }
  })()

  sessionsRequest = request

  return request.finally(() => {
    if (sequence === sessionsRequestSequence) {
      sessionsRequest = null
    }
  })
}

export function ensureWorkspaceSessions(): Promise<void> {
  if (sessionsLoaded && !sessionsStale) {
    return sessionsRequest ?? Promise.resolve()
  }

  if (sessionsRequest && !sessionsStale) {
    return sessionsRequest
  }

  return refreshWorkspaceSessions()
}

export function invalidateWorkspaceSessions({ refresh = true }: { refresh?: boolean } = {}): void {
  sessionsStale = true
  if (refresh) {
    scheduleEventRefresh()
  }
}

function scheduleEventRefresh(): void {
  if (typeof window === 'undefined') {
    return
  }

  if (refreshTimer !== null) {
    clearTimeout(refreshTimer)
  }

  refreshTimer = setTimeout(() => {
    refreshTimer = null

    // A request already in flight is superseded rather than trusted: it may
    // have read the data from before the change that scheduled this refresh.
    if (listStale && currentTargets) {
      void loadWorkspaceList(currentTargets, { force: true })
    }

    if (sessionsStale && (sessionsLoaded || sessionsRequest)) {
      void refreshWorkspaceSessions()
    }
  }, EVENT_REFRESH_COALESCE_MS)
}

// Something may have changed in the shared projects.db (workspaces live there).
$projectsChangeTick.listen(tick => {
  if (tick > 0) {
    invalidateWorkspaceList()
  }
})

// Session rows can be created/deleted/titled elsewhere; refresh the member page.
$sessionsChangeTick.listen(tick => {
  if (tick > 0) {
    invalidateWorkspaceSessions()
  }
})

// Gateway activation/reconnect or a connection/profile switch can move the data.
$gatewayActivationEpoch.listen(() => {
  invalidateWorkspaceList()
  invalidateWorkspaceSessions()
})

$apiRequestScope.listen((scope, previous) => {
  if (scope.connectionId === previous?.connectionId && scope.profile === previous?.profile) {
    return
  }

  invalidateWorkspaceList()
  invalidateWorkspaceSessions()
})

/** Clear the cache and pending coalesced refresh; used by tests and profile switches. */
export function resetWorkspaceStoreForTests(): void {
  if (refreshTimer !== null) {
    clearTimeout(refreshTimer)
    refreshTimer = null
  }

  listRequestSequence += 1
  sessionsRequestSequence += 1
  currentTargets = null
  currentTargetSignature = null
  listStale = true
  listInvalidationEpoch += 1
  listRequest = null
  listRequestSignature = null
  sessionsLoaded = false
  sessionsStale = true
  sessionsRequest = null
  $workspaceEntries.set([])
  $workspaceErrors.set([])
  $workspaceListLoading.set(false)
  $workspaceListLoaded.set(false)
  $workspaceFetchedSessions.set([])
  $workspaceKnownSessions.set([])
}
