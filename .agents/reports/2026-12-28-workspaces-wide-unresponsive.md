# Workspaces — sidebar/page unresponsive on desktop/wide, works on mobile

- **Date:** 2026-12-28
- **Area:** Workspaces CSS (`apps/desktop/src/app/workspaces/workspaces.css`)
- **Status:** Fixed (CSS layering fix)

## Symptom

On desktop / wide viewports (≥ 1024px), the Workspaces page — especially its left sidebar
(workspace switcher, member list, add-chat/add-room controls) — did not respond to clicks or
wheel input. Below the wide breakpoint / mobile, it responded normally.

## Root cause

The same layering hazard documented in `portal-pages.css` for `.page-stage > .page-sidebar-panel`:

- `.page-sidebar-panel` is `position: absolute; inset-block: 0; inset-inline-start: 0` on wide.
- In `WorkspacesView`, the sidebar is a child of `.management-panel.workspaces-page`, followed in
  DOM order by `.workspaces-shell` (which is `position: relative` and `flex: 1`).
- `.workspaces-shell` reserves the panel's width with
  `padding-inline-start: var(--portal-panel-width)`, but its box (including transparent start
  padding) still spans the sidebar area and, being later in DOM order and positioned, paints and
  hit-tests above the absolutely positioned panel with no `z-index` of its own.

So pointer events and wheel over the sidebar were swallowed by `.workspaces-shell`. Below wide, the
generic `portal-pages.css` rule turns the panel into `position: fixed; z-index: var(--portal-layer-sheet)`,
which puts it above the shell — hence mobile worked while desktop did not.

## Fix

In the `@media (min-width: 1024px)` block in `apps/desktop/src/app/workspaces/workspaces.css`, give
the Workspaces page's docked sidebar panel a stacking layer above the shell:

```css
:root[data-shell='portal']
  [data-page-surface]
  .management-panel.workspaces-page
  > .page-sidebar-panel {
  z-index: 1;
}
```

This mirrors the existing fix for `.page-stage:has(> .page-sidebar-panel) > .page-sidebar-panel`
in `portal-pages.css`.

## Files

- `apps/desktop/src/app/workspaces/workspaces.css`
