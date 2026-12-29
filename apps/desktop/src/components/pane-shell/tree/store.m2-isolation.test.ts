// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { registry } from '@/contrib/registry'
import { LAYOUT_KEYS } from '@/lib/layout-persistence'

import { group } from './model'
import { createPaneTreeStore, defaultTreeStore, isolatedPaneTreeSubStores } from './store'

// design/multi-instance-panetree.md M2: the sibling singletons (pane-handlers, parked-panes,
// store-route-collapse, store-view-splits) and the contrib registry's pane area must be scoped per
// tree-store instance, so a second (e.g. Workspaces-style) instance never shares closers/openers,
// parked panes, route-collapse, view-split memory, or contributed-pane adoption with the default
// instance -- and the default instance's own behavior is unchanged by this factoring.

const disposers: (() => void)[] = []

function registerPane(area: string, id: string, data: Record<string, unknown> = {}) {
  disposers.push(registry.register({ area, data, id, render: () => null, title: id }))
}

function secondLayoutKeys(suffix: string) {
  return {
    ...LAYOUT_KEYS,
    collapsed: `hermes.desktop.test.m2.${suffix}.collapsed.v1`,
    dismissed: `hermes.desktop.test.m2.${suffix}.dismissedPanes.v1`,
    hiddenTabs: `hermes.desktop.test.m2.${suffix}.hiddenStripTabs.v1`,
    placed: `hermes.desktop.test.m2.${suffix}.userPlacedPanes.v1`,
    preset: `hermes.desktop.test.m2.${suffix}.preset.active`,
    sharePartners: `hermes.desktop.test.m2.${suffix}.paneSharePartners.v1`,
    shares: `hermes.desktop.test.m2.${suffix}.paneShare.v1`,
    tree: `hermes.desktop.test.m2.${suffix}.tree.v2`
  }
}

beforeEach(() => {
  window.localStorage.clear()
})

afterEach(() => disposers.splice(0).forEach(dispose => dispose()))

describe('createPaneTreeStore M2 sub-store isolation', () => {
  it('keeps pane closers/openers independent per instance', () => {
    const instanceA = createPaneTreeStore({ layoutKeys: secondLayoutKeys('closersA'), ...isolatedPaneTreeSubStores() })
    const instanceB = createPaneTreeStore({ layoutKeys: secondLayoutKeys('closersB'), ...isolatedPaneTreeSubStores() })

    const closeA = () => {}

    instanceA.registerPaneCloser('shared-id', closeA)

    expect(instanceA.$panesWithCloser.get().has('shared-id')).toBe(true)
    expect(instanceA.paneCloser('shared-id')).toBe(closeA)
    // Same pane id registered only in A: B must see no closer for it at all.
    expect(instanceB.$panesWithCloser.get().has('shared-id')).toBe(false)
    expect(instanceB.paneCloser('shared-id')).toBeUndefined()
  })

  it('keeps parked panes independent per instance', () => {
    const instanceA = createPaneTreeStore({ layoutKeys: secondLayoutKeys('parkedA'), ...isolatedPaneTreeSubStores() })
    const instanceB = createPaneTreeStore({ layoutKeys: secondLayoutKeys('parkedB'), ...isolatedPaneTreeSubStores() })

    instanceA.setTreePaneParked('preview', true)

    expect(instanceA.isTreePaneParked('preview')).toBe(true)
    expect(instanceB.isTreePaneParked('preview')).toBe(false)
  })

  it('keeps route-collapsed panes independent per instance', () => {
    const instanceA = createPaneTreeStore({ layoutKeys: secondLayoutKeys('routeA'), ...isolatedPaneTreeSubStores() })
    const instanceB = createPaneTreeStore({ layoutKeys: secondLayoutKeys('routeB'), ...isolatedPaneTreeSubStores() })

    instanceA.setPaneRouteCollapsed('files', true)

    expect(instanceA.$routeCollapsedPanes.get().has('files')).toBe(true)
    expect(instanceB.$routeCollapsedPanes.get().has('files')).toBe(false)
  })

  it('keeps view-split weight memory independent per instance', () => {
    const instanceA = createPaneTreeStore({ layoutKeys: secondLayoutKeys('viewSplitsA'), ...isolatedPaneTreeSubStores() })
    const instanceB = createPaneTreeStore({ layoutKeys: secondLayoutKeys('viewSplitsB'), ...isolatedPaneTreeSubStores() })

    const tree = group(['x'], { id: 'grp' })

    instanceA.keptAsViewSplit(tree, 'phone-terminal-split', [0.4, 0.6])

    expect(instanceA.$viewSplitWeights.get().get('phone-terminal-split')).toEqual([0.4, 0.6])
    expect(instanceB.$viewSplitWeights.get().has('phone-terminal-split')).toBe(false)
  })

  it('scopes contributed-pane adoption to the owning registry area: a Workspaces-style pane never reaches the default instance', () => {
    registerPane('panes', 'chat-main', { placement: 'main' })
    registerPane('panes:workspace', 'workspace-chat:alpha', { placement: 'main' })

    const workspaceInstance = createPaneTreeStore({
      layoutKeys: secondLayoutKeys('workspaceAdopt'),
      paneArea: 'panes:workspace',
      ...isolatedPaneTreeSubStores()
    })

    // Each instance's OWN declared skeleton already contains its own anchor pane (adoption docks
    // newly-registered panes beside an existing one; it does not conjure tree nodes from nothing).
    // The assertion that matters is registry-area scoping: declaring/hydrating must never let one
    // instance's contributed data leak a pane that only the OTHER instance's registry area knows
    // about into its own tree.
    defaultTreeStore.declareDefaultTree(group(['chat-main'], { active: 'chat-main', id: 'root' }))
    workspaceInstance.declareDefaultTree(group(['workspace-chat:alpha'], { active: 'workspace-chat:alpha', id: 'root' }))

    defaultTreeStore.hydrateContributedPanes()
    workspaceInstance.hydrateContributedPanes()

    expect(defaultTreeStore.treePanesWithPrefix('workspace-chat:')).toEqual([])
    expect(defaultTreeStore.treePanesWithPrefix('chat-main')).toEqual(['chat-main'])
    expect(workspaceInstance.treePanesWithPrefix('workspace-chat:')).toEqual(['workspace-chat:alpha'])
    expect(workspaceInstance.treePanesWithPrefix('chat-main')).toEqual([])
  })

  it('defaultTreeStore keeps reading/writing the default `panes` registry area unchanged', () => {
    expect(defaultTreeStore.paneArea).toBe('panes')
  })
})
