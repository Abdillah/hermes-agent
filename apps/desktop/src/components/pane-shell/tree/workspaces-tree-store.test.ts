// @vitest-environment jsdom
/**
 * design/multi-instance-panetree.md M4 — Workspaces pane-tree instance + adapters.
 *
 * Proves the mandatory bar for this milestone: a Workspaces-area pane never reaches the default
 * (Chats) instance's registry/tree, and vice versa (M2's area scoping applied to a REAL second
 * instance, not just a synthetic test instance); and that opening the same stored session in both
 * surfaces shares one `SessionTile` record (M3) while producing two independent panes, with
 * closing one surface never evicting the other.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest'

import { closeWorkspaceChatTile, openWorkspaceChatTile, watchWorkspaceChatTiles } from '@/app/chat/workspace-chat-tile'
import { registry } from '@/contrib/registry'
import { $sessionTiles, closeSessionTile, openSessionTile } from '@/store/session-states'

import { group } from './model'
import { defaultTreeStore } from './store'
import { workspacesTreeStore } from './workspaces-tree-store'

const disposers: (() => void)[] = []

afterEach(() => {
  disposers.splice(0).forEach(dispose => dispose())
  $sessionTiles.set([])
})

describe('workspacesTreeStore (M4)', () => {
  it('is a genuinely separate instance from defaultTreeStore', () => {
    expect(workspacesTreeStore).not.toBe(defaultTreeStore)
    expect(workspacesTreeStore.paneArea).not.toBe(defaultTreeStore.paneArea)
    expect(workspacesTreeStore.paneArea).toBe('panes:workspace')
    expect(workspacesTreeStore.$layoutTree).not.toBe(defaultTreeStore.$layoutTree)
  })

  it('a pane registered in the Workspaces area is invisible to the default area, and vice versa', () => {
    disposers.push(
      registry.register({
        area: workspacesTreeStore.paneArea,
        data: { placement: 'main' },
        id: 'workspace-only-pane',
        render: () => null,
        title: 'Workspace only'
      })
    )
    disposers.push(
      registry.register({
        area: defaultTreeStore.paneArea,
        data: { placement: 'main' },
        id: 'chats-only-pane',
        render: () => null,
        title: 'Chats only'
      })
    )

    const workspaceArea = registry.getArea(workspacesTreeStore.paneArea).map(c => c.id)
    const defaultArea = registry.getArea(defaultTreeStore.paneArea).map(c => c.id)

    expect(workspaceArea).toContain('workspace-only-pane')
    expect(workspaceArea).not.toContain('chats-only-pane')
    expect(defaultArea).toContain('chats-only-pane')
    expect(defaultArea).not.toContain('workspace-only-pane')
  })
})

describe('workspace chat tile adapter (M4)', () => {
  // `watchWorkspaceChatTiles()` starts (and subscribes) ONCE for the whole app's lifetime, same as
  // `watchSessionTiles` today -- calling it again per test would stack duplicate `$sessionTiles`
  // listeners. One call here is enough: every subsequent `$sessionTiles` mutation (open/close
  // below, and `afterEach`'s reset) re-triggers its `sync()` automatically via that subscription.
  beforeAll(() => {
    workspacesTreeStore.declareDefaultTree(group(['workspace'], { active: 'workspace', id: 'ws-root' }))
    watchWorkspaceChatTiles()
  })

  it('registers a workspace-chat pane into the Workspaces area only, never the default area', () => {
    openWorkspaceChatTile('m4-session')

    const workspaceArea = registry.getArea(workspacesTreeStore.paneArea).map(c => c.id)
    const defaultArea = registry.getArea(defaultTreeStore.paneArea).map(c => c.id)

    expect(workspaceArea).toContain('workspace-chat:m4-session')
    expect(defaultArea).not.toContain('workspace-chat:m4-session')
  })

  it('shares one SessionTile record with Chats but keeps independent panes, and refcounts close', () => {
    // Chats opens the session first (the DEFAULT surface — mirrors a real `openSessionTile` call
    // with no explicit surface, exactly like `watchSessionTiles`'s caller does today).
    openSessionTile('m4-shared-session')
    // A synthetic stand-in for what the real (untouched) `watchSessionTiles` would register —
    // proving the two adapters' pane ids and registry areas never collide even for the SAME
    // underlying session.
    disposers.push(
      registry.register({
        area: defaultTreeStore.paneArea,
        data: { placement: 'main' },
        id: 'session-tile:m4-shared-session',
        render: () => null,
        title: 'Chats tile'
      })
    )

    // Workspaces opens the SAME session.
    openWorkspaceChatTile('m4-shared-session')

    const tiles = $sessionTiles.get()

    expect(tiles).toHaveLength(1)
    expect(tiles[0]?.openSurfaces).toEqual(expect.arrayContaining(['chats', 'workspaces']))

    const workspaceArea = registry.getArea(workspacesTreeStore.paneArea).map(c => c.id)
    const defaultArea = registry.getArea(defaultTreeStore.paneArea).map(c => c.id)

    expect(workspaceArea).toContain('workspace-chat:m4-shared-session')
    expect(defaultArea).toContain('session-tile:m4-shared-session')
    expect(workspaceArea).not.toContain('session-tile:m4-shared-session')
    expect(defaultArea).not.toContain('workspace-chat:m4-shared-session')

    // Closing the Workspaces tile releases only its own surface claim: the shared tile survives
    // (Chats still holds it), and the Chats-side registration is untouched.
    closeWorkspaceChatTile('m4-shared-session')

    expect($sessionTiles.get()).toHaveLength(1)
    expect($sessionTiles.get()[0]?.openSurfaces).toEqual(['chats'])
    expect(registry.getArea(defaultTreeStore.paneArea).map(c => c.id)).toContain('session-tile:m4-shared-session')

    // Closing the LAST surface (Chats) actually evicts the shared tile.
    closeSessionTile('m4-shared-session')
    expect($sessionTiles.get()).toHaveLength(0)
  })
})
