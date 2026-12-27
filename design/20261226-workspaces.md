# Workspaces — cross-agent collection of chats and rooms

- **Date:** 2026-12-26
- **Status:** M1 (backend core) + M2 (UI) + M0 canonical promote wiring + M3 takeover join flow (incl. peer re-invite) + M4 sweep/docs implemented 2026-12-26, incl. two-home probe, injection-fidelity, and install-id resolution tests. Deferred: live-socket two-gateway E2E (store/service-level takeover E2E done, `tests/gateway/test_workspace_room_takeover.py`), page render test done, canonical twins at standalone deprecation (H3)
- **Scope:** redesigned Portal shell only (Desktop redesigned + Webapp — same renderer). Classic sidebar is out of scope and unchanged.
- **Locked decisions:** goal injected ephemerally per turn from `state_meta` (`/goal`-without-loop pattern, no waking turns) · single Workspace per chat/room · goal ≤ 500 chars · unresolved members render as ghost rows with a remove action.

## 1. Context: where things live today

One renderer (`apps/desktop/src/`) serves both the Electron shell and the browser
Webapp (webapp build excludes Electron, `apps/desktop/scripts/build-webapp.mjs:45`;
gateway serves the bundle, `gateway/webapp_listener.py:309`).

| Piece | Location |
|---|---|
| Rail peers (Chats, Agents) | `app/chat/sidebar/simplified-global-nav.tsx:835` (`anchored` array) |
| Chats sidebar sections | `PortalSidebar` — Pinned → Group chats → Agents (machine → agent → projects → loose chats) |
| Session row (frontend) | `SessionInfo` (`types/hermes.ts:657`); identity = `(connection_id, profile, id)` via `sessionRowKey` (`simplified-session-identity.ts:7`) |
| Session row (backend) | `sessions` table per profile (`persistence/sqlite/_schema_ddl.py:189`); rich wire row `StoredSessionRow` (`tui_gateway/contracts/common.py:113`); `project_id` tri-state column (`NULL`=infer from cwd, `""`=detached, set=explicit) |
| Room row | `GatewayGroupRoom` keyed `canonical:<connection>:<profile>:<room_id>` (`canonical-group-registry.tsx:43`); backend `Room` (`tui_gateway/contracts/groups_bot_relay.py:58`); goal-analogue `RoomContext{purpose, notes, routing, lead_member_id}` (`:266`), stored as latest `room.context_set` event, injected user-role per discussion (`gateway/hosted_room_discussion.py:611`) |
| Existing Projects | Backend per-profile `projects.db` (`hermes_cli/projects_db.py:24`), `projects.*` RPC (`tui_gateway/methods_projects.py:33`), frontend per-agent portal projects (`PortalProject`, `store/portal-projects.ts:42`). **Unchanged by this proposal.** |

**Project vs. Workspace (kept distinct):** a *Project* is a per-agent, cwd/folder
grouping of that agent's sessions. A *Workspace* is a cross-agent collection of
chats and rooms with its own goal. The two
axes are independent — a chat may sit in both.

## 2. Identity semantics

Chat identity is a **triple**, never a bare id:

```
(connection_id, profile, resource_id)
 └ machine/backend ┘ └ agent home ┘ └ lineage root (chat) / room_id (room)
```

- `connection_id`: `'local'` for the primary connection (`LOCAL_CONNECTION_ID`,
  `apps/shared/src/backend-scope.ts:13`), else the Desktop connections-registry
  entry id. Empty/missing is *untagged* and normalized to the ambient connection
  at compare time (`sessionOwnerKey`, `simplified-session-identity.ts:21`) — it is
  never persisted as-is.
- `profile`: the owning agent profile (`'default'` fallback), matching
  `AgentSidebarOwner {connectionId: string | null, profile: string}`
  (`store/agent-sidebar-preferences.ts:7`; frontend converts `'local'` → `null`).
- `resource_id` (proposed generic column): for chats, the **lineage root id**
  (`_lineage_root_id ?? id`, `store/session.ts:460`) resolved to the live tip at
  use time — a raw session id orphans on compression; for rooms, `Room.room_id`.
  `(connection_id, profile)` reconstructs the canonical room key route exactly.

## 3. Proposed model (mirrors Project conventions per layer)

### DB — new tables in the authority profile's existing `projects.db`

```sql
CREATE TABLE workspaces (
    id                TEXT PRIMARY KEY,          -- 'w_' + token_hex(4), mirrors projects 'p_…'
    slug              TEXT NOT NULL UNIQUE,
    name              TEXT NOT NULL,
    icon              TEXT,
    color             TEXT,
    goal              TEXT NOT NULL DEFAULT '',  -- ≤500 chars, whitespace-collapsed at write
    created_at        INTEGER NOT NULL,
    archived          INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE workspace_members (
    workspace_id  TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    kind          TEXT NOT NULL,                 -- 'chat' | 'room'
    connection_id TEXT NOT NULL,                 -- 'local' or registry id
    profile       TEXT NOT NULL,
    resource_id   TEXT NOT NULL,                 -- chat: lineage root · room: room_id
    added_at      INTEGER NOT NULL,
    PRIMARY KEY (workspace_id, kind, connection_id, profile, resource_id)
);
CREATE UNIQUE INDEX idx_workspace_members_single
    ON workspace_members(kind, connection_id, profile, resource_id);
```

Naming/style follows `projects`/`project_folders` (`hermes_cli/projects_db.py:30`):
snake_case columns, `INTEGER` epoch timestamps, `INTEGER` booleans, FK `ON DELETE
CASCADE`. The unique index enforces the locked single-Workspace-per-resource rule.

### Wire — snake_case, mirrors `ProjectInfo`/`ProjectFolder`

```python
class WorkspaceMember(Result):
    kind: Literal["chat", "room"]
    connection_id: str                 # 'local' or registry id
    profile: str
    resource_id: str                   # chat: lineage root · room: room_id
    added_at: int | None = None

class WorkspaceInfo(Result):
    id: str; slug: str; name: str
    icon: str | None = None; color: str | None = None
    goal: str = ""                     # validated ≤500, whitespace-collapsed (validate_context mirror)
    archived: bool = False
    created_at: int
    members: list[WorkspaceMember] = Field(default_factory=list)
```

New RPC family `workspaces.*` following the `projects.*` registration pattern
(profile-scoped handler injection, `tui_gateway/methods_projects.py:33`):
`list / get / create / update{name,icon,color,goal} /
add_member / remove_member / archive / delete`.
Generate TS via `scripts/gen_gateway_contracts.py` (repo rule: change model →
regenerate → `tsc`).

### Frontend — camelCase, mirrors `PortalProject`

```ts
export interface PortalWorkspaceMember {
  kind: 'chat' | 'room'
  owner: AgentSidebarOwner            // { connectionId: string | null, profile: string }
  resourceId: string                  // chat: lineage root id · room: room_id
  addedAt?: number
}
export interface PortalWorkspace {
  id: string; name: string; createdAt: number
  goal: string
  members?: PortalWorkspaceMember[]
  color?: string | null; icon?: string | null; archived?: boolean
}
```

`SessionOwnerRoute.targetProfile` is deliberately **not** stored — it's a runtime
routing detail re-derived at turn time (`sessionOwnerRouteFromRow`); storage
identity is `AgentSidebarOwner`, as with portal project ownership today.

## 4. Goal application: per-turn injection from state (locked approach)

Chats use the **/goal-without-loop pattern**: the goal snapshot lives in
`state_meta` (`workspace_goal:<session_id>` in the session owner's profile DB,
written at join, updated at goal-edit, deleted at leave) and is injected
**ephemerally on every turn** through the existing `api_content` sidecar
assembly (`compose_user_api_content`, `agent/turn_context.py:128` — the same
channel as memory-recall context: stored row keeps clean content, wire bytes
carry the injection, cached prefix stays byte-stable). No waking turn, no
transcript note, no acknowledgment. Join/edit/leave take effect from the next
turn; compaction cannot lose the goal because injection re-derives from
`state_meta`, whose row is carried to the compression child by the same commit
hook as `/goal` (H2). Rooms use their existing purpose snapshot channel
unchanged (§3, H4).

**The injected block must be explicit** — a vague line ("you are now in a
workspace") will produce vague behavior. Required block, fenced like memory
context (`build_memory_context_block` precedent):

> `[Workspace goal — standing context set by the user for Workspace “<name>”]
> Goal: <goal text>
> Treat the goal as standing context for this chat: it frames how you
> interpret new requests. It does not by itself start new work.`

Rejected alternatives: waking join/leave notes (dropped 2026-12-26 — extra
full-context turn per event, acknowledgment noise, compaction paraphrase risk),
system-prompt section (cache-busting), fork/compact on leave (destroys
continuity), literal `/goal` (Ralph-loop judge/auto-continue semantics plus
one-goal-per-session conflict with the user's own goal).

**Skills are out of scope** (stripped 2026-12-26): skill catalogs are per-profile —
a name pinned at the Workspace level may not exist, or may mean something
different, on another connection/profile's agent. Revisit only with a per-profile
resolution mapping, not bare names.

## 5. UI spec (redesigned only)

- **Rail:** `workspaces` added to the `anchored` array in
  `simplified-global-nav.tsx:835`, immediately after Chats.
- **Shell:** Chats-style three-column overlay — the workspace sidebar on the
  left (workspace switcher toolbar, creator/action toolbar, and the selected
  workspace's member items), the **real chat surface** in the center (or the
  existing `GroupChatWorkspace` room view when a room row is selected), and a
  right-hand **goal + details inspector** (no member/item lists; device/owner
  metadata may appear as details). Classic sidebar remains unchanged.
- **All workspaces, no owner gate:** every connection/device's shared
  `projects.db` workspaces are loaded and merged (one probe per device, keyed
  by owner/device identity + workspace id); no upfront owner/device selector
  hides workspaces. The workspace switcher reuses the existing
  `DropdownMenu` radio-list mechanism (searchable when long, grouped by
  device, `New workspace` at the foot); selection is remembered per window.
  New workspaces are assigned to the active/current device automatically.
  Mutations route back to each workspace's source authority; partial
  device-read failures leave the reachable workspaces usable and show the
  failure.
- **Sidebar items:** Chats grouped by agent (status dot + compact relative
  time + Remove) and Rooms in a separate list (people icon, handles, time,
  Remove), with add-chat/add-room dialogs. Each dialog filters first by
  **Agent**, then by **Chat** (or **Room**) for the chosen agent. Resolved
  chat rows open in the center chat pane without leaving the Workspaces
  shell; room rows open the existing room view.
- **Ghost rows:** members whose owner route no longer resolves (deleted session,
  disbanded room, unreachable gateway) render dimmed with `resource_id` label,
  stored profile as agent label, and a Remove action. No silent pruning.
- **Dialogs:** create/edit with name (25-char portal cap, mirrors
  `PORTAL_PROJECT_NAME_MAX`), goal textarea with 500-char counter.
- **New chat / New group chat** from a Workspace prime the goal;
  chats require an agent choice (last-used default), since a Workspace spans agents.
- Eligibility: hidden plumbing sessions (canonical Bot Chats, room member
  `Group:` sessions) and archived rows are not offerable as chat members —
  the room itself is the member, not its per-member sessions.

## 6. Milestones

- **M0 — Prerequisites & prototypes (blocking).** (a) Wire canonical `groups.replicate/promote/demote` (store layer already supports per-placement promotion; canonical gateway declares none today — H4 blocker). (b) Per-turn injection prototype on one session, idle + busy (H1 checklist: wire carries block, stored row clean, cache prefix byte-stable, text-content case). (c) Pin down the canonical owner's automation-sidecar move so `workspace_goal:` prefix migrates there too (H2 residual 2). *Exit:* prototype recordings/tests green; canonical promote callable from Desktop test double.
- **M1 — Backend core.** `workspaces`/`workspace_members` tables in `projects.db`; `WorkspaceInfo`/`WorkspaceMember` contracts + generation (`gen_gateway_contracts.py`); `workspaces.*` standalone handlers via the `projects.*` profile-scoped injector (507x errors, H3/H9); `workspace_goal:` state write/clear on the owner gateway with hash snapshot (H1/H10); compression carry block in `carry_compression_automation` (+ canonical owner move from M0c); per-turn ephemeral injection via `api_content` sidecar gated on row presence (§4). *Exit:* two-home probe (H9), compaction survival rotating + in-place (H2), injection fidelity test (wire vs stored, cache stability), leave-removes-injection test.
- **M2 — Desktop/Webapp UI.** Rail peer tab `/workspaces` (`simplified-global-nav.tsx` anchored array); page + entered view with separated Chats (agent-named) / Rooms lists; create/edit dialogs (name ≤25 portal cap, goal ≤500 counter); pickers reusing resting rows + live rooms (H15); install-id resolution + label snapshots + resolution cache, stale-while-revalidate, ghost rows with Remove (H6/H11); `workspaces-copy.ts` in 9 locales (H13). *Exit:* `pnpm i18n:keys`, sidebar/rail tests updated, webapp build green, cross-Desktop resolution test (Desktop B resolves Desktop A's filing).
- **M3 — Room takeover join flow.** Desktop-orchestrated replicate → stop-fence → promote → demote → peer re-invite; idle precondition with defer/refuse UX; join warning copy ("moves this room's home"); file-without-takeover fallback badge; leave keeps authority (no move-back). *Exit:* two-gateway E2E — quiet-room takeover with goal applying next discussion, busy-room refusal, peer member re-invite, demote ordering (no split-brain window observable), membership key re-resolution after takeover. **Implemented 2026-12-26 except peer re-invite + two-gateway E2E** (busy-room refusal falls back to reference filing with notice; driver composes the goal for same-gateway rooms in `prepare_room`).
- **M4 — Hardening & docs.** Reconciliation sweep hardening (membership↔state-row divergence, H1/H9); fork/branch goal-loss documented in UI copy (H2 residual); user docs (desktop/bot-mode) + developer-guide entry; reconsider canonical twins only when standalone dialect deprecation is scheduled (H3). *Exit:* docs-drift tests green, sweep tested by fault injection (kill between the two join writes).

No `sessions.project_id` changes at any milestone; Projects/Folders behavior untouched.

## 7. Pre-evaluation: hurdles against the current system

| #   | Hurdle                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Evidence                                                                                                                                      | Mitigation / open question                                                                                                                                                                                                                               |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| H1  | **RESOLVED (wake dropped — per-turn injection).** Original hurdle: delivering the goal into an existing session without a waking turn risked direct-DB transcript appends — mid-turn sequence corruption, fencing a slow-but-live turn's flush (`messages.py:186`), landing in a compression-closed parent (`messages.py:189`), live-agent invisibility. **Decision (2026-12-26): no wake, no transcript append at all.** The goal lives only in `state_meta` and is injected ephemerally per turn via the `api_content` sidecar (`agent/turn_context.py:128`, memory-context precedent) — transcript writes stay solely owned by the session authority. Remaining obligations: (1) `state_meta` write at join/edit/leave follows the sanctioned GoalManager shared-handle pattern (`manager.py:668`/`727` — "one writer per profile every handle shares"; proven by every `/goal` write, no rogue-writer risk) and the canonical gateway reuses the `session.automation` routing precedent — residual only: membership-row + state-row are two writes across two DBs (two processes for remote members), mitigated by idempotent overwrite, owner-first ordering, and a load-time reconciliation sweep; (2) injection hook gates by `workspace_goal:` row presence (member chats only, naturally excludes messaging/cron) on both wires; mid-turn edits apply next turn by construction | `agent/turn_context.py:117`; `hermes_cli/goals/manager.py:668`; `_check_transcript_write_guards`, `persistence/sqlite/conversation/_store/messages.py:134` | Prototype injection on one session (idle + busy): verify wire bytes carry the block, stored row stays clean, cache prefix byte-stable across turns |
| H2  | **Compression may drop, paraphrase, or resurrect the goal.** Verified against the summarizer (`agent/context_compressor.py:3625`): turns are DATA to the summarizer (preamble: ignore directives inside them), so a join note is summarized like any content — likely into `## Goal`/`## Constraints & Preferences`, paraphrased, imperative tense rewritten by the temporal-anchoring rule. Exception rules that matter: (1) **verbatim** — only *security/safety* constraints stated by the user must be quoted verbatim (`:2025`); a workspace goal gets no such guarantee; (2) **reverse signals** — stop/undo/change-topic supersedes earlier work and must not be carried forward (`:2018`), which helps a leave-note only if the summarizer weights it over the earlier goal text; (3) `display_kind` rows are excluded from auto-focus derivation (`:3980`) and scaffolding never anchors the Historical Task snapshot (`conversation_compression_scaffolding.py:47`), so a workspace note gets no focus protection. In the verbatim tail a note survives word-for-word until the *next* compaction; in the summarized middle it is at the summarizer's discretion. Rooms are immune: purpose is re-read from the log and re-injected every discussion                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `agent/context_compressor.py:3625`,`:1992`,`:3975`; `agent/conversation_compression.py:2106`; `/goal` state is separate `state_meta` (`hermes_cli/goals/manager.py:630`) precisely to survive this         | Options: (a) accept paraphrase semantics (documented); (b) store `workspace_goal:<session_id>` in `state_meta`, migrated across compression like `/goal` (`migrate_goal_to_session`, `manager.py:795`), and inject ephemerally per turn (locked §4 — supersedes note re-append); (c) manual `/compress` focus on the workspace name preserves it (focus guidance `context_compressor.py:3682`) — user action, not a guarantee. Decide in MVP review |
| H3  | **Dual wires.** `projects.*` are standalone-wire only (profile-scoped registry, `methods_projects.py:33`); no canonical registration exists. New `workspaces.*` must either follow that precedent or pay for canonical twins + contract generation on both catalogs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `tui_gateway/AGENTS.md` § Transport (contract loop: model → `gen_gateway_contracts.py` → `tsc`)                                               | **Decided (2026-12-26): standalone dialect only**, mirroring `projects.*` exactly (portal sync already consumes `projects.*` per owner through the owner socket, incl. fail-closed capability probe + local fallback). Canonical twins deferred until Hermes deprecates the standalone dialect — revisit then, bundled with canonical `groups.promote` wiring (H4) if that lands first                                                                                                                                   |
| H4  | **Two-authority writes.** Filing a room writes the Workspace row in the authority profile's `projects.db`, but any room-side stamp must be written by the room's *own* authority — `groups.context` refuses non-local authority (`_local_authority`, `gateway/hosted_room_context.py:36`). Non-atomic pair                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `gateway/hosted_room_context.py:36`                                                                                                           | **Revised (2026-12-26): joining a Workspace takes over room authority to the Workspace owner** — replicate log → `groups.promote` (confirm, reason=workspace-join) → `groups.demote` on the old authority → peer grants re-issued; afterwards the driver is local to the Workspace authority and goal injection needs no cross-gateway lookup or stamp. Preconditions: room idle, both gateways online, promote declared on the target (canonical gateway does **not** declare `groups.promote` today — blocker, §7 H4-addendum). Leave does not move authority back. Fallback when takeover unavailable: file-without-takeover with explicit UI badge, goal deferred                                                                                                            |
| H5  | **Placement split.** Canonical gateway rooms use `placement='profile'` (profile `state.db`); standalone serve uses `placement='shared'` (`shared-state.db`) — see `gateway/session_group_controls.py:193` vs `tui_gateway/methods_groups.py:441`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `_hosted_store.py:40`                                                                                                                         | Workspace membership resolution must go through `groups.state` on the owning gateway; never read room tables directly from the workspace authority                                                                                                       |
| H6  | **`connection_id` is per-Desktop registry-local.** Another Desktop's registry id for the same gateway differs; membership rows written by Desktop A don't resolve on Desktop B                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Registry ids in `store/connection-registry-state.ts`; canonical room keys embed them too (`canonical-group-registry.tsx:46`)                  | **Resolved design:** store the gateway's stable `install_id` (UUID minted at `~/.hermes/install_id`, `hermes_cli/install_identity.py:61`; served via `/api/status`) in the membership `connection_id` segment — never a registry id, never `'local'` (relative to the reader). The association UUID↔connection already exists twice: registry entries carry `label` + `installId` (`global.d.ts:1430`,`:1449`) and fleet roster sources carry `{connectionId, installId, label}` (`fleet-roster.ts:154`). UI resolves UUID → registry connection (duplicate registrations of one backend: active/primary, else first reachable — `onePinnedRowPerChat` precedent) → `label`; renaming a connection in Settings updates display automatically with no membership change. Unresolvable UUID → ghost row with stored label snapshot. Filing requires the owner's install id (known from the roster/status of the gateway just talked to; fetch first if absent)                                                                                                                                 |
| H7  | **RESOLVED — working directory deleted (2026-12-26).** A single path string is meaningless across gateways/profiles (host-relative validity, `session_workdir.py:236`); spec carries no path field — cwd remains the per-session/Project concern it is today. Also deletes the Electron-picker/Webapp-textfield split (old H16 affordance) | — | — |
| H8  | **RESOLVED — pinned skills stripped (2026-12-26).** Skill catalogs are per-profile: a bare skill name pinned at Workspace level may not exist, or may resolve differently, on another connection/profile's agent. No skill field in schema/wire/UI/join-prompt; revisit only with per-profile resolution mapping                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | —                                                                                                                                             | —                                                                                                                                                                                                                                                        |
| H9  | **Profile scope under multiplex.** `workspaces.*` handlers must be `@_profile_scoped` like `projects.*` (`methods_projects.py:38`) and probed with two homes — a workspace in profile A's `projects.db` filing chats from profile B (same gateway process, different home) is the sharp edge                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `tui_gateway/AGENTS.md` § Profile scope                                                                                                       | **Decided (2026-12-26): reuse the `projects.*` pattern end to end, no new mechanism.** (1) `workspaces.*` handlers register through the same profile-scoped injector (`methods_projects.py:33`; new error codes 507x beside 5061–5063), authority profile always from the explicit param, never ambient/launch. (2) Join: state-row write under the *member* profile's scope first (owner-first, H1), membership write under the *authority* profile's scope second, reconciliation sweep on Workspace load covers a crash between them. (3) Turn-time injection needs no new scoping — the turn already runs under its owning profile's runtime scope, so the `state_meta` read is correctly homed. (4) Acceptance: two-home probe — Workspace under A, file B's chat, assert goal injects in B's turn and is invisible under A's scope                                                                                                                                                 |
| H10 | **Goal injection is a prompt-injection surface.** Anyone who can add a chat to a Workspace can place ≤500 chars into that agent's user-role context                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Room purpose has the same property and is gated by room-control authority                                                                     | **Decided (2026-12-26): filing permission ≡ prompt permission, per session.** (1) Write methods ride the existing full-interactive-grant transport gate (no new auth machinery). (2) Member `state_meta` writes execute only on the member session's own gateway handler, under that profile's scope — the Desktop orchestrates authority + owner calls over each connection's existing authenticated channel; an authority gateway never writes a foreign DB. (3) Backend validation at write: goal ≤500 chars whitespace-collapsed (validate_context mirror), fenced injection block (§4). (4) Trust equivalence documented: anyone who can call `workspaces.*` can already `prompt.submit` to the same agent (Webapp sign-in is already shell-equivalent, `desktop.md:148`)                                                                                                                          |
| H11 | **Ghost-resolution fan-out.** Rendering the tab resolves every member across every connection — N RPCs with timeouts, dedupe, and stale-reply fencing (portal sync already solves this shape at `portal-projects-sync.ts:100`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `store/portal-projects-sync.ts` epochs/dedupe                                                                                                 | **Decided (2026-12-26): three-layer handling, reusing portal sync.** (1) Membership rows are backend-authoritative (`projects.db`), never cache. (2) Resolution results (title/preview, last-active, live-vs-ghost, labels) persist in a renderer `persistentAtom` keyed by owner+resource (precedents: `$portalProjectSessions`, `$portalAgentProjects`), seeded by label snapshots taken at filing time — origin-local like other `portalSidebar.*` keys unless added to `SHARED_KEYS`; display freshness only, never correctness. (3) Per-owner resolution jobs with epochs/dedupe/timeouts (`portal-projects-sync.ts:100`), capped concurrency; tab paint is stale-while-revalidate: cached rows first, background upgrade in place, timeout → ghost row with stored label                                                                                                                                          |
| H12 | **Terminology collision.** "Workspace" already means cwd lanes internally (`workspace-groups.ts`, `session.workspace.move`, `SidebarWorkspaceTree`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `app/chat/sidebar/projects/workspace-groups.ts:47`                                                                                            | **Decided (2026-12-26): ignore.** The internal cwd-lane "workspace" naming is a legacy leftover with no user-facing surface; new identifiers are already distinct (`PortalWorkspace`/`workspaces.*` vs `SidebarWorkspaceTree`/`session.workspace.move`). Renaming existing symbols would be pure churn across classic+redesigned consumers — accepted grep ambiguity only                                                                                                                         |
| H13 | **i18n + copy-anchor tests.** Portal copy is hand-maintained in 8 locales (`portal-projects-copy.ts`); several tests assert on literal strings (`simplified-agent-sidebar.test.tsx` expects `'New project'`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `portal-projects-copy.ts:44`                                                                                                                  | **Decided (2026-12-26): new `workspaces-copy.ts`** following the established redesigned pattern (32 existing `*-copy.ts` modules; `redesign-copy.ts:1` documents per-module copy as the redesign system's mechanism — the big catalog is the legacy/general surface). Typed `Record<BundledLocale,…>` (9 locales, compile-enforced), `redesignCopy('workspaces', …)` namespace for pack overrides, function entries only where wording depends on a value. Existing Project strings/tests untouched; update only rail/sidebar-structure anchored tests; gate on `pnpm i18n:keys` + sidebar tests                                                                                                                                                                                    |
| H14 | **Token accumulation (transformed, accepted residual).** Original form (permanent note per join/edit/leave) is dead — waking notes dropped. Residual: per-turn goal block rides the `api_content` sidecar and replays with each past user message until compaction summarizes the region — linear growth × ≤125 tokens (500-char cap), cache-discounted, self-resetting at compaction; goal edits/leaves now cost zero transcript tokens. Accepted as-is (memory-recall precedent); current-turn-only ephemeral injection rejected for breaking replay fidelity                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | §4 semantics                                                                                                                                  | Coalesce rapid edits (one note per save burst); UI warns on frequent edits                                                                                                                                                                               |
| H15 | **Eligibility filtering.** Sidebar lists already exclude hidden/archived/cron/messaging rows by default; the Workspace picker must reuse those filters or it will offer Bot Chats and room-member plumbing sessions as "chats"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `use-agent-sidebar.ts:279` resting-list filters                                                                                               | **Decided (2026-12-26): reuse, no new eligibility logic.** Chat picker = resting-list rows (same filters: no hidden Bot Chats/`Group:` sessions, archived, cron, subagent/tool sources — `use-agent-sidebar.ts:279`, backend deny-lists `methods_session.py:443`), grouped by agent with name labeling; already-member chats disabled with their Workspace name (single-membership index by `(install_id, profile, lineage_root)`). Room picker = live `groups.list` rooms only (disbanded excluded). `add_member` still validates existence on the owner at filing time                                                                                                                                                                                                             |
| H16 | **Electron-only affordances.** Folder picking (`pickProjectFolder`) is native; Webapp needs free-text path entry and per-machine validation messaging                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `store/projects.ts` `pickProjectFolder`                                                                                                       | Gate picker on host capability (`isBrowserHostedDesktop()`), fall back to text field                                                                                                                                                                     |

## 8. Explicitly out of scope

- Renaming Project → Folder (reverted).
- Cross-Desktop sync beyond install-id resolution (H6 resolved by storing `install_id`; registry-id storage explicitly rejected).
- Multi-Workspace membership (locked single).
- Room-side schema changes (MVP keeps filing Workspace-side only, per H4).
- Pinned skills (per-profile catalogs make bare names non-portable across connections/profiles; H8).
- Working directory field (host-relative path is meaningless across gateways/profiles; H7).
