import { atom } from 'nanostores'

/** The Chats drill-down path: null device = device list; device = its agent list; + agent = its
 *  sessions. Remembered per renderer window (survives view switches); starts at devices otherwise. */
export interface PortalAgentDrill {
  machine: null | string
  agent: null | string
}

export const $portalAgentDrill = atom<PortalAgentDrill>({ machine: null, agent: null })

export function resetPortalAgentDrill(): void {
  $portalAgentDrill.set({ machine: null, agent: null })
}
