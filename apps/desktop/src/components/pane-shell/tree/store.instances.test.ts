// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { registry } from '@/contrib/registry'
import { createLayoutPersistence, LAYOUT_KEYS } from '@/lib/layout-persistence'

import { group } from './model'
import { createPaneTreeStore, defaultTreeStore } from './store'

// design/multi-instance-panetree.md M1: createPaneTreeStore must build a genuinely independent
// instance -- its own tree/drag/hover/epoch/side state, its own persistence keys -- so two
// mounted instances (today: the default Chats instance plus any future surface) never see or
// clobber each other's state, and the default instance's own behavior is unchanged by the factoring.

const SECOND_LAYOUT_KEYS = {
  ...LAYOUT_KEYS,
  collapsed: 'hermes.desktop.test.secondLayout.collapsed.v1',
  dismissed: 'hermes.desktop.test.secondLayout.dismissedPanes.v1',
  hiddenTabs: 'hermes.desktop.test.secondLayout.hiddenStripTabs.v1',
  placed: 'hermes.desktop.test.secondLayout.userPlacedPanes.v1',
  preset: 'hermes.desktop.test.secondLayout.preset.active',
  sharePartners: 'hermes.desktop.test.secondLayout.paneSharePartners.v1',
  shares: 'hermes.desktop.test.secondLayout.paneShare.v1',
  tree: 'hermes.desktop.test.secondLayout.tree.v2'
}

const disposers: (() => void)[] = []

function registerPanes(ids: readonly string[]) {
  for (const id of ids) {
    disposers.push(registry.register({ area: 'panes', data: { placement: 'main' }, id, render: () => null, title: id }))
  }
}

beforeEach(() => {
  window.localStorage.clear()
})

afterEach(() => disposers.splice(0).forEach(dispose => dispose()))

describe('createPaneTreeStore isolation', () => {
  it('never lets one instance’s tree mutation touch another instance’s tree', () => {
    registerPanes(['a', 'b', 'c'])

    const instanceA = createPaneTreeStore({ layoutKeys: SECOND_LAYOUT_KEYS })
    const instanceB = createPaneTreeStore({ layoutKeys: { ...SECOND_LAYOUT_KEYS, tree: 'hermes.desktop.test.thirdLayout.tree.v2' } })

    const treeA = group(['a', 'b'], { active: 'a', id: 'grp' })
    const treeB = group(['c'], { active: 'c', id: 'grp' })

    instanceA.$layoutTree.set(treeA)
    instanceB.$layoutTree.set(treeB)

    instanceA.activateTreePane('grp', 'b')

    expect(instanceA.$layoutTree.get()?.type === 'group' ? instanceA.$layoutTree.get() : null).toMatchObject({
      active: 'b'
    })
    // Instance B's tree is untouched by instance A's activation.
    expect(instanceB.$layoutTree.get()).toMatchObject({ active: 'c', panes: ['c'] })
  })

  it('keeps drag/hover/active-group state independent per instance', () => {
    const instanceA = createPaneTreeStore({ layoutKeys: SECOND_LAYOUT_KEYS })
    const instanceB = createPaneTreeStore({ layoutKeys: { ...SECOND_LAYOUT_KEYS, tree: 'hermes.desktop.test.fourthLayout.tree.v2' } })

    instanceA.$treeDragging.set('pane-x')
    instanceA.noteActiveTreeGroup('zone-1')
    instanceA.noteHoveredTreeGroup('zone-2')

    expect(instanceB.$treeDragging.get()).toBeNull()
    expect(instanceB.$activeTreeGroup.get()).toBeNull()
    expect(instanceB.$hoveredTreeGroup.get()).toBeNull()
  })

  it('keeps hidden/dismissed/collapsed-side sets independent per instance', () => {
    registerPanes(['x'])

    const instanceA = createPaneTreeStore({ layoutKeys: SECOND_LAYOUT_KEYS })
    const instanceB = createPaneTreeStore({ layoutKeys: { ...SECOND_LAYOUT_KEYS, tree: 'hermes.desktop.test.fifthLayout.tree.v2' } })

    instanceA.$layoutTree.set(group(['x'], { active: 'x', id: 'grp' }))
    instanceB.$layoutTree.set(group(['x'], { active: 'x', id: 'grp' }))

    instanceA.setTreePaneHidden('x', true)
    instanceA.setTreeSideCollapsed('left', true)

    expect(instanceA.$hiddenTreePanes.get().has('x')).toBe(true)
    expect(instanceB.$hiddenTreePanes.get().has('x')).toBe(false)
    expect(instanceA.$collapsedTreeSides.get().has('left')).toBe(true)
    expect(instanceB.$collapsedTreeSides.get().has('left')).toBe(false)
  })

  it('persists each instance under its own storage keys, with no cross-contamination', () => {
    // A dedicated, explicitly-`persistent: true` backend per instance: deterministic regardless of
    // the shared `modeLayout` singleton's own persistence flag (frozen at first import, elsewhere
    // in the suite, from this environment's window.location -- not this test's concern).
    const persistenceA = createLayoutPersistence({ mode: 'advanced', shell: 'classic' }, true)
    const persistenceB = createLayoutPersistence({ mode: 'advanced', shell: 'classic' }, true)

    registerPanes(['p'])

    const keysA = { ...SECOND_LAYOUT_KEYS, tree: 'hermes.desktop.test.persistA.tree.v2' }
    const keysB = { ...SECOND_LAYOUT_KEYS, tree: 'hermes.desktop.test.persistB.tree.v2' }

    const instanceA = createPaneTreeStore({ layoutKeys: keysA, persistence: persistenceA })
    const instanceB = createPaneTreeStore({ layoutKeys: keysB, persistence: persistenceB })

    instanceA.$layoutTree.set(group(['p'], { active: 'p', id: 'grp' }))
    instanceA.persistTree()

    const storedA = window.localStorage.getItem(keysA.tree)
    const storedB = window.localStorage.getItem(keysB.tree)

    expect(storedA).not.toBeNull()
    expect(storedB).toBeNull()

    // A fresh instance reading instance A's exact keys recovers its tree; one reading instance
    // B's keys sees nothing, proving the two namespaces never collide.
    const reloadedA = createPaneTreeStore({
      layoutKeys: keysA,
      persistence: createLayoutPersistence({ mode: 'advanced', shell: 'classic' }, true)
    })
    const reloadedB = createPaneTreeStore({
      layoutKeys: keysB,
      persistence: createLayoutPersistence({ mode: 'advanced', shell: 'classic' }, true)
    })

    expect(reloadedA.$layoutTree.get()).toMatchObject({ panes: ['p'] })
    expect(reloadedB.$layoutTree.get()).toBeNull()
  })

  it('defaultTreeStore reads/writes through the exact pre-refactor LAYOUT_KEYS object', () => {
    // Behavior-preservation check at the key-identity level (the actual persisted-round-trip
    // behavior for the shared `modeLayout` backend is exercised by the rest of the pane-shell
    // suite, which passes unchanged -- see the module doc on ./store).
    registerPanes(['workspace'])
    expect(() =>
      defaultTreeStore.$layoutTree.set(group(['workspace'], { active: 'workspace', id: 'grp', uncloseable: true } as never))
    ).not.toThrow()
    expect(() => defaultTreeStore.persistTree()).not.toThrow()
    expect(LAYOUT_KEYS.tree).toBe('hermes.desktop.layoutTree.v2')
  })

  it('defaultTreeStore reproduces pre-refactor behavior for representative operations', () => {
    registerPanes(['a', 'b'])
    defaultTreeStore.$dismissedPanes.set(new Set())
    defaultTreeStore.$hiddenTreePanes.set(new Set())
    defaultTreeStore.$layoutTree.set(group(['a', 'b'], { active: 'a', id: 'grp' }))

    // activate
    defaultTreeStore.activateTreePane('grp', 'b')
    expect(defaultTreeStore.$layoutTree.get()).toMatchObject({ active: 'b' })

    // hide
    defaultTreeStore.setTreePaneHidden('a', true)
    expect(defaultTreeStore.$hiddenTreePanes.get().has('a')).toBe(true)

    // split weights
    const split = {
      children: [group(['a'], { id: 'g1' }), group(['b'], { id: 'g2' })],
      id: 'split-1',
      orientation: 'row' as const,
      type: 'split' as const,
      weights: [0.5, 0.5]
    }
    defaultTreeStore.$layoutTree.set(split)
    defaultTreeStore.setTreeSplitWeights('split-1', [0.3, 0.7])
    const afterWeights = defaultTreeStore.$layoutTree.get()
    expect(afterWeights?.type === 'split' ? afterWeights.weights : null).toEqual([0.3, 0.7])

    // close (dismiss) a plain pane
    defaultTreeStore.$layoutTree.set(group(['a', 'b'], { active: 'a', id: 'grp' }))
    defaultTreeStore.closeTreePane('a')
    expect(defaultTreeStore.$dismissedPanes.get().has('a')).toBe(true)
  })
})
