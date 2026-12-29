import { randomUuid } from '@hermes/shared'
import { atom } from 'nanostores'

import { markSessionCreatedThisRun } from '@/app/session/hooks/use-session-actions/created-this-run'
import {
  createGatewaySession,
  desktopSessionCreateParams
} from '@/app/session/hooks/use-session-actions/session-create-request'
import { upsertOptimisticSession } from '@/app/session/hooks/use-session-actions/utils'
import { requestGatewayForAgent } from '@/store/gateway'
import { type AgentProfileRoute, isLegacyNewChatProfile, normalizeProfileKey } from '@/store/profile'
import { resolveNewSessionCwd } from '@/store/projects'
import { $sessions, sessionMatchesStoredId } from '@/store/session'
import { isWorkspaceDraftId, WORKSPACE_DRAFT_PREFIX } from '@/store/session-tile-identity'
import type { SessionCreateResponse, SessionInfo } from '@/types/hermes'

import type { WorkspaceWireMember } from './model'

export interface WorkspaceDraftOwner {
  connectionId: string | null
  profile: string
  targetProfile?: string
}

export interface WorkspaceDraftFiled {
  member: WorkspaceWireMember
  row: SessionInfo
  storedSessionId: string
}

export interface WorkspaceDraft {
  id: string
  workspaceKey: string
  workspaceId: string
  workspaceName: string
  workspaceGoal: string
  authorityConnectionId: string | null
  authorityProfile: string
  owner: WorkspaceDraftOwner
  memberConnectionId: string
  memberProfile: string
  requestId: string
  createdAt: number
  status: 'draft' | 'filed'
  filed?: WorkspaceDraftFiled
}

export interface CreateWorkspaceDraftInput {
  workspaceKey: string
  workspaceId: string
  workspaceName: string
  workspaceGoal: string
  authorityConnectionId: string | null
  authorityProfile: string
  owner: WorkspaceDraftOwner
  memberConnectionId: string
}

export interface CreatedWorkspaceDraftSession {
  runtimeId: string
  storedSessionId: string
  row: SessionInfo
  member: WorkspaceWireMember
  info: SessionCreateResponse['info']
  ownerRoute: AgentProfileRoute | null
  profile: string
}

/** Renderer-only drafts opened by Workspaces' "New chat". They have no backend session until the
 *  first submit; closing the tab (or leaving the page) discards them. */
export const $workspaceDrafts = atom<readonly WorkspaceDraft[]>([])

function normalizeOwner(owner: WorkspaceDraftOwner): WorkspaceDraftOwner {
  const connectionId = (owner.connectionId ?? '').trim() || null
  const profile = normalizeProfileKey(owner.profile)
  const targetProfile = owner.targetProfile ? normalizeProfileKey(owner.targetProfile) : undefined

  return { connectionId, profile, ...(targetProfile ? { targetProfile } : {}) }
}

export function workspaceDraftOwnerRoute(draft: Pick<WorkspaceDraft, 'owner'>): AgentProfileRoute | null {
  const connectionId = (draft.owner.connectionId ?? '').trim()

  if (!connectionId) {
    return null
  }

  const owner = normalizeOwner(draft.owner)

  return {
    connectionId,
    profile: owner.profile,
    ...(owner.targetProfile ? { targetProfile: owner.targetProfile } : {})
  }
}

export function workspaceDraftMember(
  draft: Pick<WorkspaceDraft, 'memberConnectionId' | 'memberProfile' | 'id' | 'createdAt'>
): WorkspaceWireMember {
  return {
    kind: 'chat',
    connection_id: draft.memberConnectionId,
    profile: draft.memberProfile,
    resource_id: draft.id,
    added_at: Math.floor(draft.createdAt / 1000)
  }
}

export function workspaceDraftSessionRow(draft: WorkspaceDraft): SessionInfo {
  const ownerConnectionId = (draft.owner.connectionId ?? '').trim()
  const now = draft.createdAt / 1000

  return {
    connection_id: ownerConnectionId || undefined,
    ended_at: null,
    id: draft.id,
    input_tokens: 0,
    is_active: true,
    is_default_profile: draft.memberProfile === 'default',
    last_active: now,
    message_count: 0,
    model: null,
    output_tokens: 0,
    preview: null,
    profile: draft.memberProfile,
    provisional: true,
    source: 'desktop',
    started_at: now,
    title: null,
    tool_call_count: 0
  }
}

export function createWorkspaceDraft(input: CreateWorkspaceDraftInput): WorkspaceDraft {
  const owner = normalizeOwner(input.owner)
  const draft: WorkspaceDraft = {
    id: `${WORKSPACE_DRAFT_PREFIX}${randomUuid()}`,
    workspaceKey: input.workspaceKey,
    workspaceId: input.workspaceId,
    workspaceName: input.workspaceName,
    workspaceGoal: input.workspaceGoal,
    authorityConnectionId: input.authorityConnectionId,
    authorityProfile: input.authorityProfile,
    owner,
    memberConnectionId: input.memberConnectionId,
    memberProfile: normalizeProfileKey(owner.targetProfile || owner.profile),
    requestId: randomUuid(),
    createdAt: Date.now(),
    status: 'draft'
  }

  $workspaceDrafts.set([...$workspaceDrafts.get(), draft])

  return draft
}

export function findReusableWorkspaceDraft(
  workspaceKey: string,
  owner: WorkspaceDraftOwner
): WorkspaceDraft | undefined {
  const target = normalizeOwner(owner)

  return $workspaceDrafts
    .get()
    .find(
      draft =>
        draft.workspaceKey === workspaceKey &&
        draft.status === 'draft' &&
        draft.owner.connectionId === target.connectionId &&
        draft.owner.profile === target.profile &&
        draft.owner.targetProfile === target.targetProfile
    )
}

export function workspaceDraftById(id: string): WorkspaceDraft | undefined {
  return $workspaceDrafts.get().find(draft => draft.id === id)
}

export function syncWorkspaceDraftWorkspace(id: string, patch: { workspaceName: string; workspaceGoal: string }): void {
  const current = $workspaceDrafts.get()
  let changed = false
  const next = current.map(draft => {
    if (
      draft.id !== id ||
      (draft.workspaceName === patch.workspaceName && draft.workspaceGoal === patch.workspaceGoal)
    ) {
      return draft
    }

    changed = true

    return { ...draft, ...patch }
  })

  if (changed) {
    $workspaceDrafts.set(next)
  }
}

export function completeWorkspaceDraft(id: string, filed: WorkspaceDraftFiled): void {
  $workspaceDrafts.set(
    $workspaceDrafts.get().map(draft => (draft.id === id ? { ...draft, status: 'filed' as const, filed } : draft))
  )
}

export function discardWorkspaceDraft(id: string): void {
  if (!isWorkspaceDraftId(id)) {
    return
  }

  const current = $workspaceDrafts.get()
  const next = current.filter(draft => draft.id !== id)

  if (next.length !== current.length) {
    $workspaceDrafts.set(next)
  }
}

const inflightDraftCreates = new Map<string, Promise<CreatedWorkspaceDraftSession | null>>()

async function createDraftSession(
  draftId: string,
  preview: string | null,
  requestGateway: Parameters<typeof createGatewaySession>[2]
): Promise<CreatedWorkspaceDraftSession | null> {
  const draft = workspaceDraftById(draftId)

  if (!draft) {
    return null
  }

  const route = workspaceDraftOwnerRoute(draft)
  const requestedProfile = draft.memberProfile
  const cwd = resolveNewSessionCwd(requestedProfile)
  const params = {
    ...(await desktopSessionCreateParams(
      cwd,
      route,
      requestedProfile,
      route === null && isLegacyNewChatProfile(requestedProfile)
    )),
    request_id: draft.requestId
  }
  const created = await createGatewaySession(route, params, requestGateway)
  const stored = created.stored_session_id

  if (!stored) {
    const close = route
      ? requestGatewayForAgent(route.connectionId, route.profile, 'session.close', { session_id: created.session_id })
      : requestGateway('session.close', { session_id: created.session_id })
    await close.catch(() => undefined)

    return null
  }

  try {
    await requestGatewayForAgent(
      draft.owner.connectionId,
      draft.memberProfile,
      'workspaces.set_member_goal',
      {
        profile: draft.memberProfile,
        session_id: stored,
        workspace_id: draft.workspaceId,
        name: draft.workspaceName,
        goal: draft.workspaceGoal
      },
      15_000
    )
    await requestGatewayForAgent(
      draft.authorityConnectionId,
      draft.authorityProfile,
      'workspaces.add_member',
      {
        profile: draft.authorityProfile,
        id: draft.workspaceId,
        kind: 'chat',
        connection_id: draft.memberConnectionId,
        member_profile: draft.memberProfile,
        resource_id: stored
      },
      15_000
    )
  } catch (error) {
    const close = route
      ? requestGatewayForAgent(route.connectionId, route.profile, 'session.close', { session_id: created.session_id })
      : requestGateway('session.close', { session_id: created.session_id })
    await close.catch(() => undefined)
    throw error
  }

  markSessionCreatedThisRun(stored)
  upsertOptimisticSession(created, stored, null, preview?.trim() || null, null, undefined, route)

  const row = $sessions.get().find(candidate => sessionMatchesStoredId(candidate, stored))

  if (!row) {
    throw new Error('The created chat did not resolve in the session cache.')
  }

  return {
    runtimeId: created.session_id,
    storedSessionId: stored,
    row,
    member: {
      kind: 'chat',
      connection_id: draft.memberConnectionId,
      profile: draft.memberProfile,
      resource_id: stored
    },
    info: created.info,
    ownerRoute: route,
    profile: draft.memberProfile
  }
}

/** Create the real backend session for an unsent Workspaces draft, on its first submit only.
 *  Single-flight per draft so a retried submit cannot mint a twin. */
export function createWorkspaceDraftSession(
  draftId: string,
  preview: string | null,
  requestGateway: Parameters<typeof createGatewaySession>[2]
): Promise<CreatedWorkspaceDraftSession | null> {
  const existing = inflightDraftCreates.get(draftId)

  if (existing) {
    return existing
  }

  const pending = createDraftSession(draftId, preview, requestGateway).finally(() => {
    if (inflightDraftCreates.get(draftId) === pending) {
      inflightDraftCreates.delete(draftId)
    }
  })
  inflightDraftCreates.set(draftId, pending)

  return pending
}
