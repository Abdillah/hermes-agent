// @vitest-environment jsdom
/**
 * design/multi-instance-panetree.md M3 — session-tile ownership.
 *
 * Decision: a shared runtime with refcounted close/evict (design doc's option
 * (b)), not per-surface tile duplication (option (a)). The underlying
 * `SessionTile` row (and therefore its draft/transcript/queue state, all keyed
 * by `storedSessionId` elsewhere in the codebase) is ONE shared record across
 * surfaces — opening the same session in two surfaces must not fork it, and
 * closing in one surface must not destroy it while another surface still
 * holds it open. Only the open/close lifecycle (`tile.openSurfaces`) is
 * refcounted; independent PANE/visual state across surfaces is already
 * provided by M1/M2 (separate registry areas + separate pane-handlers/
 * parked-panes/route-collapse/view-split stores per tree instance).
 */
import { afterEach, describe, expect, it } from 'vitest'

import { $sessionTiles, closeSessionTile, DEFAULT_TILE_SURFACE, openSessionTile } from '@/store/session-states'

describe('session-tile ownership across surfaces (M3)', () => {
  afterEach(() => {
    $sessionTiles.set([])
  })

  it('opening the same session from a second surface does not fork the tile', () => {
    openSessionTile('shared-session', 'right', undefined, undefined, undefined, 'chats')
    openSessionTile('shared-session', 'right', undefined, undefined, undefined, 'workspaces')

    const tiles = $sessionTiles.get()

    expect(tiles).toHaveLength(1)
    expect(tiles[0]?.storedSessionId).toBe('shared-session')
    expect(tiles[0]?.openSurfaces).toEqual(['chats', 'workspaces'])
  })

  it('re-opening the same surface is idempotent (no duplicate surface entries)', () => {
    openSessionTile('shared-session', 'right', undefined, undefined, undefined, 'chats')
    openSessionTile('shared-session', 'right', undefined, undefined, undefined, 'chats')

    expect($sessionTiles.get()[0]?.openSurfaces).toEqual(['chats'])
  })

  it('closing in one surface releases only that surface, keeping the tile for the other', () => {
    openSessionTile('shared-session', 'right', undefined, undefined, undefined, 'chats')
    openSessionTile('shared-session', 'right', undefined, undefined, undefined, 'workspaces')

    closeSessionTile('shared-session', 'chats')

    const tiles = $sessionTiles.get()

    expect(tiles).toHaveLength(1)
    expect(tiles[0]?.openSurfaces).toEqual(['workspaces'])
  })

  it('closing the LAST surface actually removes the tile (matches pre-M3 single-surface behavior)', () => {
    openSessionTile('shared-session', 'right', undefined, undefined, undefined, 'chats')
    openSessionTile('shared-session', 'right', undefined, undefined, undefined, 'workspaces')

    closeSessionTile('shared-session', 'chats')
    closeSessionTile('shared-session', 'workspaces')

    expect($sessionTiles.get()).toHaveLength(0)
  })

  it('every existing single-surface caller (no surface arg) behaves exactly as before: open then close removes it', () => {
    openSessionTile('legacy-caller-session')

    expect($sessionTiles.get()).toHaveLength(1)
    expect($sessionTiles.get()[0]?.openSurfaces).toEqual([DEFAULT_TILE_SURFACE])

    closeSessionTile('legacy-caller-session')

    expect($sessionTiles.get()).toHaveLength(0)
  })

  it('a tile opened before M3 (no openSurfaces field) still closes on the first close call', () => {
    // Simulates a tile restored from a pre-M3 persisted/seeded state, or any
    // path that sets $sessionTiles directly without going through
    // openSessionTile (e.g. seeding in another test, or a future reconciliation
    // path) -- tileSurfaces()'s fallback to [DEFAULT_TILE_SURFACE] must make
    // closeSessionTile's default-surface call still a one-shot removal.
    $sessionTiles.set([{ storedSessionId: 'legacy-tile' }])

    closeSessionTile('legacy-tile')

    expect($sessionTiles.get()).toHaveLength(0)
  })
})
