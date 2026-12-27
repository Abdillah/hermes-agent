import { Codecs, persistentAtom } from '@/lib/persisted'

/** Redesign-only Workspaces selection: a `workspaceEntryKey` (owner/device + workspace id), or null
 *  when the user never chose (first workspace answers). Remembered per window like the Chats scope. */
export const $portalWorkspaceSelected = persistentAtom<null | string>(
  'hermes.desktop.portalWorkspace.selected.window.v1',
  null,
  Codecs.nullableText
)
