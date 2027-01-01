"""Resolve a remote Python 3 interpreter over POSIX SSH probes.

Nix/slim Hermes installs keep their interpreter inside the install closure and expose no
``python3`` on the login PATH; the ``hermes`` launcher exports ``HERMES_PYTHON`` pointing at it.
The probe prefers a normal PATH interpreter, then explicit/venv locations, then the launcher's
exported interpreter. Callers cache the path per connection.
"""

from __future__ import annotations

import re
import shlex

REMOTE_PYTHON_PROBE = r'''python_bin=""
python_is_v3() {
  [ -n "$1" ] && [ -x "$1" ] || return 1
  "$1" -c 'import sys; raise SystemExit(0 if sys.version_info[0] >= 3 else 1)' >/dev/null 2>&1
}
for candidate in python3 python; do
  resolved=$(command -v "$candidate" 2>/dev/null || true)
  if python_is_v3 "$resolved"; then
    python_bin=$resolved
    break
  fi
done
if [ -z "$python_bin" ] && python_is_v3 "${HERMES_PYTHON:-}"; then
  python_bin=$HERMES_PYTHON
fi
if [ -z "$python_bin" ]; then
  for candidate in "$HOME/.hermes/hermes-agent/venv/bin/python3" \
      "$HOME/.hermes/hermes-agent/venv/bin/python" \
      "/usr/local/bin/python3" "/opt/homebrew/bin/python3"; do
    if python_is_v3 "$candidate"; then
      python_bin=$candidate
      break
    fi
  done
fi
if [ -z "$python_bin" ]; then
  hermes_bin=$(command -v hermes 2>/dev/null || true)
  if [ -z "$hermes_bin" ]; then
    for candidate in "$HOME/.local/bin/hermes" "$HOME/.nix-profile/bin/hermes" \
        "/usr/local/bin/hermes" "/etc/profiles/per-user/$USER/bin/hermes" \
        "/run/current-system/sw/bin/hermes"; do
      if [ -x "$candidate" ]; then
        hermes_bin=$candidate
        break
      fi
    done
  fi
  if [ -n "$hermes_bin" ] && [ -f "$hermes_bin" ]; then
    line=$(grep '^[[:space:]]*export HERMES_PYTHON=' "$hermes_bin" 2>/dev/null | head -n 1 || true)
    py=${line#*=}
    py=${py#\'}; py=${py%\'}
    py=${py#\"}; py=${py%\"}
    if python_is_v3 "$py"; then
      python_bin=$py
    fi
  fi
fi
printf '%s\n' "$python_bin"'''

_UNSAFE_PATH_RE = re.compile(r"[^A-Za-z0-9_./+-]")


def parse_remote_python(output: object) -> str:
    """The absolute interpreter path from probe output, or ``""`` when none was found."""
    lines = [line.strip() for line in str(output or "").splitlines() if line.strip()]
    path = lines[-1] if lines else ""
    if not path.startswith("/") or any(ch in path for ch in "\x00\r\n"):
        return ""
    return path


def format_remote_python(path: str) -> str:
    """A safe shell word for an already-validated absolute remote interpreter path."""
    return path if not _UNSAFE_PATH_RE.search(path) else shlex.quote(path)
