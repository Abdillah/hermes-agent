# Xifr release history

Annotated history of xifr release tags. Newest first.

| Tag | Commit | Tagged | Notes |
|---|---|---|---|
| `v1.1.1+xifr.6` | `02d79d8399f` | 2027-01-02 | Workspaces Details inspector opens as a narrow overlay sheet (tap outside to close); Portal composer row-growth stays stable under Webapp CSS zoom (including Webview probe scaling); Chats rows show their Workspaces workspace name in quiet text; browser-hosted mode stops reporting a remote display and tool-panel plugin panes open as sheets on narrow viewports; Kanban REST task creation accepts the `kanban_create` target object plus `session_id`/`thread_id` shorthand that builds and subscribes the target, with task lineage; the New workspace form adds a connected-device picker and creates on the chosen device; gateway discovery resolves a linked `<root>/profiles` directory to its multiplexer root so remote named profiles attach instead of timing out with `gateway_starting:deadline`. |
| `v1.1.1+xifr.5` | `d4492b413d4` | 2027-01-01 | Remote SSH Python resolution via PATH, venv, or the `hermes` launcher's `HERMES_PYTHON` (NixOS/slim installs) for gateway startup, Workspaces rename, Desktop lifecycle, and managed-update observation; Workspaces draft tiles send again; Workspaces member rows gain Chats' session context menu with Remove inside it; compact mobile composer hides the model switcher and dictate mic while a reply runs and shows action titles on touch hold; unsent Workspaces drafts stay usable; `?profile=all` ignores aggregate selectors; the default profile cannot be disabled (root-scope bypass workarounds removed); POSIX SSH payloads use a Nushell-safe base64-decoded bash wrapper; add Xifroon workflow guidance, changelog, and release history. |
| `v1.1.1+xifr.4` | `0d4e510f6a6` | 2026-12-31 | Default sandbox image runs as non-root uid/gid 1000:1000 with passwordless sudo; Docker backend omits `no-new-privileges` for non-root images and keeps tmpfs writable. |
| `v1.1.1+xifr.3` | `466a3c4d5c2` | 2026-12-30 | SSH machine identity file field in Desktop/Webapp; `.env` key path/key-text resolution; `~` expansion. |
| `v1.1.1+xifr.2` | `e83dc2cbbc5` | 2026-12-30 | Workspaces cache and appearance controls; chat-tab agent names; nested touch menu fix; codicons update; Nix pnpm deps hash; Desktop SSH bash login-env wrapping. |
| `v1.1.1+xifr.1` | `95c51f94500` | 2026-12-28 | Workspaces (Chats-style UI); patchelf 0.19.3 pin. |
| `v1.0.4-xifr.2` | `d060660ddb1` | 2026-12-21 | Rebased on v1.0.4: install env, cron fail-fast, stable tags, corrected Kanban thread targeting. |
| `v1.0.4-xifr.1` | `961ec4f94b2` | 2026-12-16 | Pre-rebase xifr main snapshot. |

`latest` currently points to `v1.1.1+xifr.6`.
