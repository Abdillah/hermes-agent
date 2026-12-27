# Chats — per-agent view (anti-clutter)

- **Date:** 2026-12-27
- **Status:** proposal
- **Scope:** redesigned Portal shell only (Desktop redesigned + Webapp — same renderer). Classic sidebar untouched.
- **Problem:** the Chats sidebar lists every agent's sessions in one long column (Pinned → Group chats → machine → agent cards). With many agents/machines the wall of cards is cluttered; the user wants to **manage sessions per agent**, not all sessions from all agents in one place.

## 1. Idea

Chats operates on **one agent at a time by default**: pick an agent and see only its sessions (its projects, loose chats, and its rooms). "All agents" stays available in the same switcher for overview/search but is no longer the default surface.

## 2. UI

**Agent switcher (replaces the card wall as the entry point)**
- Directly under the Chats title; reuses the existing agent avatar dropdown on the New-chat row as the scope control: avatar + agent name + machine label (e.g. *artful · This device*), chevron opens a menu: **All agents**, then every agent grouped by machine.
- Same switcher pattern as the Workspaces tab (2026-12-26 design) so the two rail peers feel consistent.

**Scoped view (one agent selected — the new default)**
- The list collapses to that agent only, reusing the rows/sections already shipped:
  - **Pinned** — visible at **every** scope level (always the first section). In a scoped view it lists the scoped agent's pins; in All-agents mode it lists all pins. **Clicking a pinned session dives to its session level** — expands/nests its device and agent (and opens the session), so the hierarchy reveals where that pin lives instead of only jumping away.
  - **Projects** — this agent's folders, the existing `PortalAgentProjects` subtree
  - **Chats** — loose sessions via `FocusedSessionList` (show-more paging unchanged; branch clusters unchanged)
  - **Rooms (Group chats)** — **unchanged / not touched by this proposal**: the existing Group chats section stays exactly as today (same placement, same list, no scope filtering). Only *chats* get the per-agent scoping.
  - **New chat** creates for the scoped agent (the avatar on the row *is* the switcher, so create and scope cannot disagree)

**All-agents view (explicit choice, not default)**
- Today's layout unchanged: Pinned → Group chats → machine → agent cards. Kept for cross-agent search and at-a-glance unread counts.

**Defaults & persistence**
- Opening Chats restores the **last selected scope**, remembered per window (persisted atom, like other portal prefs). Decided 2026-12-27: remember-last wins over follow-focused-chat (which would jump the list whenever a background chat gains focus).
- On first run (no stored scope), fall back to the focused chat's agent; if none, All agents.
- Global search still searches everything; scope filters browsing, not finding.

## 3. Implementation notes (cheap — no new data paths)

- `use-agent-sidebar` already buckets every row by agent (`sessionsByAgent`); the per-agent sections (`PortalAgentProjects`, `FocusedSessionList`, room rows) already render one agent at a time inside their cards.
- Change is a scope filter + switcher in `PortalSidebar.sections()`: when scoped, render the single agent's sections full-width instead of the card wall; when "All", render today's tree unchanged.
- Rooms filtering is a predicate over the existing `Group chats` matches list (member profile + connection install id).

## 4. Phasing

1. **Scoped view + switcher:** agent switcher under the title; one selected agent's sections full-width; "All agents" still renders the existing tree. Existing tests adapt by selecting "All agents" fixtures.
2. **Optional polish:** exclusive accordion in All-agents view (only one agent card expanded at a time; the focused chat's agent auto-expanded) so overview mode also declutters.

## 5. Open decisions

- **Default scope:** **decided 2026-12-27 — remember last selected scope** (persisted per window); first run falls back to the focused chat's agent, else All agents.
- **Pinned in scoped view:** visible at all levels (decided 2026-12-27) — scoped pins when an agent is selected, all pins in All-agents mode. Clicking a pinned session dives to its session level (expands its device + agent).
- **Rooms:** **decided 2026-12-27 — Rooms are separated, exactly as now.** The Group chats section is not filtered or restyled by agent scoping; Workspace membership never feeds it. No open questions remain.
