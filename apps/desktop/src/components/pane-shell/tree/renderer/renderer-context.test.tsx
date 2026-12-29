// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { registry } from '@/contrib/registry'
import { LAYOUT_KEYS } from '@/lib/layout-persistence'
import { stubMenuDomApis } from '@/test/jsdom'

import { group } from '../model'
import { createPaneTreeStore, defaultTreeStore } from '../store'
import { PaneTreeProvider, usePaneTree } from '../store-context'

import { LayoutTreeRoot } from '.'

// design/multi-instance-panetree.md M1 "context-aware renderer": a SECOND <LayoutTreeRoot
// store={instance}> must render and act on THAT instance, never the default (Chats) one --
// proof that the renderer tree resolves its store via usePaneTree()/PaneTreeProvider end to end,
// not just that createPaneTreeStore itself produces isolated state (see store.instances.test.ts).

const SECOND_LAYOUT_KEYS = {
  ...LAYOUT_KEYS,
  collapsed: 'hermes.desktop.test.rendererSecond.collapsed.v1',
  dismissed: 'hermes.desktop.test.rendererSecond.dismissedPanes.v1',
  hiddenTabs: 'hermes.desktop.test.rendererSecond.hiddenStripTabs.v1',
  placed: 'hermes.desktop.test.rendererSecond.userPlacedPanes.v1',
  preset: 'hermes.desktop.test.rendererSecond.preset.active',
  sharePartners: 'hermes.desktop.test.rendererSecond.paneSharePartners.v1',
  shares: 'hermes.desktop.test.rendererSecond.paneShare.v1',
  tree: 'hermes.desktop.test.rendererSecond.tree.v2'
}

const disposers: (() => void)[] = []

function registerPane(id: string) {
  disposers.push(
    registry.register({
      area: 'panes',
      data: { placement: 'main' },
      id,
      render: () => <span data-pane-marker={id}>{id}</span>,
      title: id
    })
  )
}

/** Reads the in-scope instance's resolved-group marker so a test can assert which store a
 *  subtree actually resolved, independent of the rendered pane content above. */
function InstanceMarker() {
  const tree = usePaneTree()

  return <span data-instance-marker={tree.$layoutTree.get() === defaultTreeStore.$layoutTree.get() ? 'default' : 'other'} />
}

beforeEach(() => {
  window.localStorage.clear()
  stubMenuDomApis()
  registerPane('alpha')
  registerPane('beta')
})

afterEach(() => {
  cleanup()
  disposers.splice(0).forEach(dispose => dispose())
})

describe('LayoutTreeRoot context wiring', () => {
  it('a second LayoutTreeRoot given a non-default store renders and activates THAT instance, not defaultTreeStore', () => {
    const other = createPaneTreeStore({ layoutKeys: SECOND_LAYOUT_KEYS })

    act(() => {
      defaultTreeStore.$layoutTree.set(group(['alpha'], { id: 'g-default' }))
      other.$layoutTree.set(group(['beta'], { id: 'g-other' }))
    })

    const { container } = render(
      <>
        <LayoutTreeRoot />
        <LayoutTreeRoot store={other} />
      </>
    )

    const panes = [...container.querySelectorAll('[data-pane-marker]')].map(el => el.getAttribute('data-pane-marker'))

    expect(panes).toContain('alpha')
    expect(panes).toContain('beta')

    // Mutating the SECOND instance must never touch the default instance's tree.
    act(() => other.setTreePaneHidden('beta', true))

    expect(defaultTreeStore.$hiddenTreePanes.get().has('beta')).toBe(false)
    expect(other.$hiddenTreePanes.get().has('beta')).toBe(true)
    expect(defaultTreeStore.$layoutTree.get()?.id).toBe('g-default')
    expect(other.$layoutTree.get()?.id).toBe('g-other')
  })

  it('usePaneTree() inside a mounted root resolves the SAME instance the root was given', () => {
    const other = createPaneTreeStore({ layoutKeys: SECOND_LAYOUT_KEYS })

    act(() => {
      defaultTreeStore.$layoutTree.set(group(['alpha'], { id: 'g-default-2' }))
      other.$layoutTree.set(group(['beta'], { id: 'g-other-2' }))
    })

    const { container } = render(
      <>
        <PaneTreeProvider store={defaultTreeStore}>
          <InstanceMarker />
        </PaneTreeProvider>
        <PaneTreeProvider store={other}>
          <InstanceMarker />
        </PaneTreeProvider>
      </>
    )

    const markers = [...container.querySelectorAll('[data-instance-marker]')].map(el =>
      el.getAttribute('data-instance-marker')
    )

    expect(markers).toEqual(['default', 'other'])
  })
})
