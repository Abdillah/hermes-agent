# Xifroon Changelog

Record decisions and notable changes here, newest first.

## 2027-01-01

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
