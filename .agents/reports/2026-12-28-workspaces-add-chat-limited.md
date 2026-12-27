# Workspaces — "Add a chat" picker shows only a limited, single-agent slice

- **Date:** 2026-12-28
- **Area:** Workspaces (`apps/desktop/src/app/workspaces/`)
- **Status:** Fixed + regression test

## Symptom

In a Workspace, clicking **Add a chat** offered only a small set of chats, apparently from one
agent even when the install had multiple agents and devices.

## Root cause

`WorkspacesView` sourced the picker directly from `$sessions`:

```ts
const sessions = useStore($sessions)
```

`$sessions` is the Chats sidebar's **recents page**, capped at `SIDEBAR_SESSIONS_PAGE_SIZE` (50
rows) across all profiles/connections and sorted by recency. A busy agent with 50 recent chats
could fill that entire merged window, crowding every other agent (and older chats) out of the
picker. The picker also had no way to load more, so it could never reach another agent's older
chats even though those sessions existed on the backend.

The same limitation affected `rowForChatMember`, which resolved Workspace member rows only against
the loaded recents page, so valid older members could render as ghost rows.

## Fix

- Fetch a dedicated session page for the Workspaces surface via
  `listAllProfileSessions(500, 1, 'exclude', 'recent', 'all', { excludeSources: [...] })`, using
  the sidebar's exclusions (`cron`, `kanban`, `oneshot`, `subagent`, `tool`, `acp`, messaging
  sources) and the all-profiles merge (Electron splices connected registry devices).
- Merge fetched rows with the live `$sessions` overlay (live rows win) keyed by
  `sessionRowKey`, so local renames/state still win and sessions are not duplicated.
- Use the merged list for both the Add-a-chat picker and workspace member resolution.
- Group Add-a-chat options by agent (`<optgroup>` with the qualified agent/device label) per the
  Workspaces design, and exclude delegated subagent sessions.
- Added a regression test that seeds a busy/local recents page while the dedicated fetch returns
  chats from other agents and a remote device, asserting all options appear grouped by agent and
  duplicates collapse.

## Files

- `apps/desktop/src/app/workspaces/index.tsx`
- `apps/desktop/src/app/workspaces/sidebar.tsx`
- `apps/desktop/src/app/workspaces/index.test.tsx`

## Verification

- `pnpm exec vitest run src/app/workspaces/index.test.tsx` — 16 passed.
