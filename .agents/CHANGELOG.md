# Xifroon Changelog

Record decisions and notable changes here, newest first.

## 2027-01-02

- **Workspaces create device picker** — the New workspace form now lists connected devices and
  routes creation to the chosen device's gateway, instead of always using the active device.
- **Remote profiles on a linked `profiles` directory** — gateway discovery now resolves a
  symlinked `<root>/profiles` (for example `machines/<host>/profiles`) to the real Hermes root, so
  named profiles served by the default multiplexer attach with an `Ox13`-style connection instead
  of timing out with `gateway_starting:deadline`.
- **Composer second-row flicker in Webviews** — the grown-row width probe now derives its
  layout-vs-screen scale from the probe's own box (`browserUiScale`), so hosts and WebKit builds
  that scale the page without `currentCSSZoom` or `--browser-ui-scale` no longer mis-measure the
  draft and flip the composer between one and two rows.

## 2027-01-01

- **Kanban REST task targeting** — `POST /api/plugins/kanban/tasks` now accepts the
  `kanban_create` `target` object, plus `session_id` or `thread_id` shorthand that builds the
  Telegram target from the session's persisted origin or the platform's configured home channel;
  a session-derived target also stamps task lineage and wakes the matching chat lane.
- **Workspace names beside Chats** — a chat that belongs to a Workspace now shows that
  workspace's name as quiet, faded text beside its row in the Chats list, so member chats stay
  identifiable outside Workspaces.
- **Composer flicker at one wrapped row** — the grown-row width probe is normalized for the
  Webapp's CSS zoom, so a scaled-below-100% window no longer flips the Portal composer between
  its one-row and two-row layouts while typing just past one full row.
- **Workspaces Details inspector on narrow windows** — the inspector is now a collapsible pane
  like Chats' right sidebar: below wide it opens as an overlay sheet over the chat instead of
  squeezing the chat column, and a tap on the chat/backdrop dismisses it.
- **SSH remote Python resolution** — gateway SSH lifecycle, Workspaces SSH file rename, Desktop
  SSH lifecycle and managed-update observation now resolve a remote Python 3 interpreter instead
  of assuming `python3` is on PATH. NixOS/slim installs expose it via the `hermes` launcher's
  `HERMES_PYTHON`; this fixes the remote startup refusal `Could not prove that the remote Hermes
  install is clear for SSH startup.`
- **Mobile composer busy controls** — on compact widths a running reply hides the model switcher
  and the dictate mic so Steer · Queue · Stop stay legible; the action buttons now show their
  title on a touch press-and-hold without firing the action on release.
- **Workspaces draft send** — an unsent Workspaces draft opened as a tile is no longer held in the
  session loader, so the composer accepts its first message and creates the real session.
- **Workspaces chat context menu** — Workspace chat rows now open Chats' right-click session menu
  (rename, pin, mark read/unread, branch, archive, delete, appearance, copy ID, move to project),
  and the inline Remove button is gone from chat, ghost, and room rows — Remove now lives in the
  context menu.
- **Workspaces tabs** — the workspace fallback screen is no longer a fake tab; only open chat and
  room tabs appear, and closing any tab (including the last remaining one) returns to the workspace
  screen without reopening or restoring the dismissed tab.
- **Nushell-safe SSH wrapper** — POSIX SSH payloads ship via a base64-decoded `bash -c` wrapper
  with no login-shell-specific quote splicing; fixes Nushell parsing the login-env capture script.
- **Default profile stays enabled** — top-level `enable: false` is ignored for the default profile;
  only named profiles can be disabled. Removed the special-case root-scope bypasses added for a
  disabled default profile.

## 2026-12-31

- **Sandbox default user** — `nousresearch/hermes-sandbox:desktop` runs as non-root `pn`
  (`1000:1000`) with passwordless `sudo`; the Docker backend omits `no-new-privileges` for
  non-root images and keeps its tmpfs mounts writable.
- **SSH POSIX probe** — the initial `uname -s` probe runs under `bash -c` in both the Python and
  Electron SSH transports so Nushell/fish/csh login shells detect as POSIX; amended into
  `v1.1.1+xifr.2`.
- **Workspaces draft chats** — unsent Workspaces drafts no longer stay in `Loading chat` or block
  their first prompt submit.
- **Aggregate profile selector** — `?profile=all` is skipped by off-loop secret-source preparation
  instead of logging `Profile 'all' does not exist`.
- **Release tracking** — added `.agents/RELEASE.md` for annotated xifr tag history and the
  Xifroon Workflow note in `AGENTS.md`.
