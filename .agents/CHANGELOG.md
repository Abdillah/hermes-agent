# Xifroon Changelog

Record decisions and notable changes here, newest first.

## 2027-01-01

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
