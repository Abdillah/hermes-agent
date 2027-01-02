import { createElement } from 'react'

import { togglePaneReveal } from '@/components/pane-shell'
import {
  $narrowViewport,
  registerPaneCloser,
  removeTreePane,
  revealTreePane,
  setTreeSideCollapsed
} from '@/components/pane-shell/tree/store'
import { registry } from '@/contrib/registry'
import type { PluginWorkspaceOptions } from '@/contrib/types'
import { openOverviewPane, OVERVIEW_PANE_ID } from '@/store/overview-pane'
import { $portalShell } from '@/store/shell-variant'
import {
  prepareRegisteredToolPanel,
  registerToolPanelPane,
  unregisterToolPanelPane
} from '@/store/tool-panel-panes'

/** Open (or re-front) a plugin-rendered workspace tile, or dock it into the redesign's right-hand
 *  tool panel when `surface === 'tool-panel'` (HADESK-194). */
export function openPluginWorkspace(id: string, options: PluginWorkspaceOptions): () => void {
  const key = (id ?? '').trim()

  if (!key || typeof options?.render !== 'function') {
    throw new Error('openWorkspace: an id and a render function are required')
  }

  const paneId = `plugin-workspace:${key}`
  const inToolPanel = options.surface === 'tool-panel' && $portalShell.get()
  // On a narrow Portal viewport a docked right tool panel splits the chat row and
  // squeezes the transcript to a sliver. Park the pane as a main tab and open it
  // as a sheet instead; wide viewports keep the docked tool panel.
  const narrowSheet = inToolPanel && $narrowViewport.get()

  if (inToolPanel && !narrowSheet) {
    registerToolPanelPane(paneId)
  }

  const dispose = registry.register({
    area: 'panes',
    data: {
      approvalScope: options.approvalScope,
      collapsible: inToolPanel ? true : undefined,
      dock:
        options.dock ??
        (narrowSheet
          ? { pane: 'workspace', pos: 'center' }
          : inToolPanel ? { pane: OVERVIEW_PANE_ID, pos: 'center' } : { pane: 'workspace', pos: 'center' }),
      headerVeto: options.headerVeto,
      minWidth: options.minWidth ?? '22rem',
      placement: inToolPanel && !narrowSheet ? 'right' : 'main',
      tabLead: options.tabLead,
      uncloseable: options.uncloseable
    },
    id: paneId,
    render: options.headerVeto
      ? () =>
          createElement(
            'div',
            { className: 'flex h-full min-h-0 w-full flex-col', 'data-plugin-page': '' },
            createElement('div', { className: 'relative flex min-h-0 w-full flex-1 flex-col' }, options.render())
          )
      : options.render,
    title: options.title ?? key
  })

  const close = () => {
    registerPaneCloser(paneId)
    unregisterToolPanelPane(paneId)
    dispose()
    removeTreePane(paneId)
    options.onClose?.()
  }

  registerPaneCloser(paneId, close)

  if (inToolPanel && !narrowSheet) {
    openOverviewPane()
    setTreeSideCollapsed('right', false)
    prepareRegisteredToolPanel(paneId)
  }

  revealTreePane(paneId)

  if (narrowSheet) {
    // The narrow overlay listener matches against its last rendered contribution
    // list, so fire once now and again after React commits the new registration.
    const openSheet = () => togglePaneReveal(paneId, 'open')

    openSheet()

    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(openSheet)
    }
  }

  return close
}
