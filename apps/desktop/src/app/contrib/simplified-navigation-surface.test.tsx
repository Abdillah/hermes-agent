import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useNavigate } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { $widthClass } from '@/app/redesign/breakpoints'
import { $shellSheet } from '@/app/shell/shell-sheet'
import { setForegroundPaneTree } from '@/components/pane-shell/tree/foreground'
import { group, split } from '@/components/pane-shell/tree/model'
import {
  $hiddenStripTabs,
  $hiddenTreePanes,
  $layoutTree,
  defaultTreeStore,
  noteActiveTreeGroup,
  setTreePaneHidden
} from '@/components/pane-shell/tree/store'
import { $routeCollapsedPanes } from '@/components/pane-shell/tree/store-route-collapse'
import { workspacesTreeStore } from '@/components/pane-shell/tree/workspaces-tree-store'
import { RootTooltipProvider } from '@/components/ui/tooltip'
import { $sidebarOpen, setSidebarOpen } from '@/store/layout'
import { $shellChoice } from '@/store/shell-variant'
import type * as WindowsStore from '@/store/windows'

import { SimplifiedNavigationSurface } from './simplified-navigation-surface'

const isAuxiliaryWindow = vi.hoisted(() => vi.fn(() => false))

vi.mock('@/store/windows', async importOriginal => ({
  ...(await importOriginal<typeof WindowsStore>()),
  isAuxiliaryWindow
}))

function Surface() {
  const navigate = useNavigate()

  return (
    <SimplifiedNavigationSurface
      onNavigate={item => {
        if (item.route) {
          navigate(item.route)
        }
      }}
    />
  )
}

function mount(route = '/') {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <RootTooltipProvider>
        <Surface />
      </RootTooltipProvider>
    </MemoryRouter>
  )
}

beforeEach(() => {
  isAuxiliaryWindow.mockReturnValue(false)
  $shellChoice.set(true)
  $widthClass.set('wide')
  $shellSheet.set(null)
  $hiddenStripTabs.set(new Set())
  $hiddenTreePanes.set(new Set())
  $routeCollapsedPanes.set(new Set())
  $layoutTree.set(null)
  noteActiveTreeGroup(null)
  setSidebarOpen(true)
})

afterEach(() => {
  cleanup()
  $shellChoice.set(false)
  $widthClass.set('wide')
  $shellSheet.set(null)
  $hiddenStripTabs.set(new Set())
  $hiddenTreePanes.set(new Set())
  $routeCollapsedPanes.set(new Set())
  setForegroundPaneTree(defaultTreeStore)
  workspacesTreeStore.$layoutTree.set(null)
  workspacesTreeStore.noteActiveTreeGroup(null)
  $layoutTree.set(null)
  noteActiveTreeGroup(null)
  setSidebarOpen(true)
})

it('keeps global navigation while the sidebar is closed, and reopens it on a rail switch to Chats or Workspaces', () => {
  mount()
  act(() => setSidebarOpen(false))
  expect(screen.getByRole('navigation', { name: 'Hermes' })).toBeTruthy()
  // A destination with no panel leaves the folded sidebar alone.
  fireEvent.click(screen.getByRole('button', { name: 'Hermes Market' }))
  expect($routeCollapsedPanes.get().has('sessions')).toBe(true)
  expect($sidebarOpen.get()).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: 'Workspaces' }))
  expect($sidebarOpen.get()).toBe(true)
  act(() => setSidebarOpen(false))
  fireEvent.click(screen.getByRole('button', { name: 'Hermes Market' }))
  expect($sidebarOpen.get()).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: 'Chats' }))
  // Back on Chats the route stops collapsing the pane and the sidebar opens by default.
  expect($routeCollapsedPanes.get().has('sessions')).toBe(false)
  expect($sidebarOpen.get()).toBe(true)
})

it('opens the Workspaces page sheet by default when its rail is picked below wide', async () => {
  $widthClass.set('medium')
  mount('/capabilities')
  fireEvent.click(screen.getByRole('button', { name: 'Workspaces' }))
  await waitFor(() => expect($shellSheet.get()).toBe('page'))
})

it('renders no global navigation rail in a popped-out chat or subagent watch window', () => {
  isAuxiliaryWindow.mockReturnValue(true)

  mount()

  expect(screen.queryByRole('navigation', { name: 'Hermes' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Hermes Market' })).toBeNull()
})

it('collapses sessions on global pages without hiding them, so an attempted reveal cannot show them', () => {
  mount('/capabilities')
  expect($routeCollapsedPanes.get().has('sessions')).toBe(true)
  // The pane is collapsed for the route, not hidden: it stays mounted (route-collapse.test.tsx).
  expect($hiddenTreePanes.get().has('sessions')).toBe(false)
  act(() => setTreePaneHidden('sessions', false))
  expect($routeCollapsedPanes.get().has('sessions')).toBe(true)
  expect($hiddenStripTabs.get().has('sessions')).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: 'Chats' }))
  expect($routeCollapsedPanes.get().has('sessions')).toBe(false)
  expect($sidebarOpen.get()).toBe(true)
})

// Each shell keeps its own arrangement (lib/layout-persistence.ts): a tab hidden in classic is
// classic's, the redesign never inherits it, and switching back hands it back untouched.
it('restores classic page visibility when v2 is disabled while preserving explicit tab hides', () => {
  mount('/capabilities')
  act(() => $shellChoice.set(false))
  expect(screen.queryByRole('navigation')).toBeNull()
  expect($routeCollapsedPanes.get().has('sessions')).toBe(false)
  expect($hiddenTreePanes.get().has('sessions')).toBe(false)
  act(() => $hiddenStripTabs.set(new Set(['sessions'])))
  act(() => $shellChoice.set(true))
  fireEvent.click(screen.getByRole('button', { name: 'Chats' }))
  expect($hiddenTreePanes.get().has('sessions')).toBe(false)
  act(() => $shellChoice.set(false))
  expect($hiddenStripTabs.get().has('sessions')).toBe(true)
  expect($hiddenTreePanes.get().has('sessions')).toBe(true)
})

it('keeps Workspaces active and Chats collapsed after switching from Chats when a Workspaces chat tile takes focus', async () => {
  mount('/')
  const workspaces = screen.getByRole('button', { name: 'Workspaces' })
  const chats = screen.getByRole('button', { name: 'Chats' })
  expect(chats.getAttribute('aria-current')).toBe('page')

  fireEvent.click(workspaces)
  expect(workspaces.getAttribute('aria-current')).toBe('page')
  expect($routeCollapsedPanes.get().has('sessions')).toBe(true)

  act(() => {
    workspacesTreeStore.$layoutTree.set(
      group(['workspace', 'workspace-chat:chat-one'], { active: 'workspace-chat:chat-one', id: 'workspace-chats' })
    )
    workspacesTreeStore.noteActiveTreeGroup('workspace-chats')
    setForegroundPaneTree(workspacesTreeStore)
  })

  await waitFor(() => expect(workspaces.getAttribute('aria-current')).toBe('page'))
  expect(chats.hasAttribute('aria-current')).toBe(false)
  expect($routeCollapsedPanes.get().has('sessions')).toBe(true)
})

it('shows sessions for a focused chat tile even with a global page in the workspace', () => {
  $layoutTree.set(
    split('row', [
      group(['workspace'], { id: 'workspace-group' }),
      group(['session-tile:chat-one'], { id: 'chat-group' })
    ])
  )
  noteActiveTreeGroup('workspace-group')
  mount('/capabilities')
  expect($routeCollapsedPanes.get().has('sessions')).toBe(true)
  act(() => noteActiveTreeGroup('chat-group'))
  expect($routeCollapsedPanes.get().has('sessions')).toBe(false)
  act(() => noteActiveTreeGroup('workspace-group'))
  expect($routeCollapsedPanes.get().has('sessions')).toBe(true)
})
