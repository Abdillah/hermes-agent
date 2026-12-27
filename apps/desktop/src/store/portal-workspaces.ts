import { Codecs, persistentAtom } from '@/lib/persisted'

/** Redesign-only Workspaces selection: a `workspaceEntryKey` (owner/device + workspace id), or null
 *  when the user never chose (first workspace answers). Remembered per window like the Chats scope. */
export const $portalWorkspaceSelected = persistentAtom<null | string>(
  'hermes.desktop.portalWorkspace.selected.window.v1',
  null,
  Codecs.nullableText
)

/** The last opened Workspace chat or room, keyed by `workspaceEntryKey`, so switching workspaces or
 *  reopening Workspaces restores the same center item. Remembered per window. */
export interface PortalWorkspaceLastMember {
  memberKey: string
  roomKey?: string
}

function sanitizeLastMembers(value: unknown): Record<string, PortalWorkspaceLastMember> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {}
  }

  const out: Record<string, PortalWorkspaceLastMember> = {}

  for (const [workspaceKey, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      continue
    }

    const { memberKey, roomKey } = entry as { memberKey?: unknown; roomKey?: unknown }

    if (typeof memberKey !== 'string' || !memberKey) {
      continue
    }

    out[workspaceKey] = typeof roomKey === 'string' && roomKey ? { memberKey, roomKey } : { memberKey }
  }

  return out
}

export const $portalWorkspaceLastMember = persistentAtom<Record<string, PortalWorkspaceLastMember>>(
  'hermes.desktop.portalWorkspace.lastMember.window.v1',
  {},
  Codecs.json(sanitizeLastMembers)
)
