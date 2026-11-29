"""systemd service PATH/workdir/env resolution helpers for the gateway unit.

The unit template stays in ``hermes_cli.gateway``; this module owns the service PATH/workdir and
the wrapper-provided Node directory. Facade state is read through ``_gw()`` (late binding) so
callers and tests that patch ``hermes_cli.gateway`` keep working.
"""

from __future__ import annotations

import os
from contextlib import suppress
from pathlib import Path


def _gw():
    from hermes_cli import gateway  # late: the facade imports this module
    return gateway


def build_service_path_dirs(project_root: Path | None = None) -> list[str]:
    """Build PATH directory list for service units, excluding non-existent dirs."""
    gw = _gw()
    if project_root is None:
        project_root = gw.PROJECT_ROOT

    def _is_dir(path: Path) -> bool:
        try:
            return path.is_dir()
        except OSError:
            return False

    candidates = []
    # Python and dependency executable paths are selected at boot, not persisted.
    hermes_home = gw.get_hermes_home()
    extras = (project_root / "node_modules" / ".bin", hermes_home / "node" / "bin", hermes_home / "node_modules" / ".bin")
    for extra in extras:
        if _is_dir(extra):
            candidates.append(str(extra))
    return candidates


def stable_service_working_dir() -> str:
    """WorkingDirectory that won't disappear under systemd (HERMES_HOME, else PROJECT_ROOT). cwd is
    irrelevant to ``-m`` resolution, and a pinned transient checkout rots: systemd fails at CHDIR
    (status=200) before Python loads, so the unit self-heal never runs and Restart=always crash-loops."""
    gw = _gw()
    with suppress(OSError):
        home = Path(gw.get_hermes_home())
        if home.is_dir():
            return str(home.resolve())
    return str(gw.PROJECT_ROOT)


def service_node_path_dir(*, system: bool, home_dir: str | None = None) -> str | None:
    """Directory holding the wrapper-provided ``HERMES_NODE``, remapped for a --system target."""
    value = os.environ.get("HERMES_NODE", "").strip()
    if not value:
        return None
    if system and home_dir:
        value = _gw()._remap_path_for_user(value, home_dir)
    node_dir = Path(value).parent
    return str(node_dir) if node_dir.is_dir() else None


__all__ = [
    "build_service_path_dirs",
    "service_node_path_dir",
    "stable_service_working_dir",
]
