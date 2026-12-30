"""Resolve a saved SSH connection's private-key reference.

The connection registry stores ``keyPath`` verbatim so the route identity stays stable. At dial time
the value may be a literal path, ``~``-relative, or an environment reference (``${VAR}``,
``${env:VAR}``, ``$VAR``) backed by the Hermes home's ``.env`` or the process environment. An env
value that is itself a PEM/OpenSSH private key is materialized to a private 0600 file before it is
passed to ``ssh -i``.
"""

from __future__ import annotations

import hashlib
import os
import re
import stat
import tempfile
from pathlib import Path
from typing import Any, Mapping, Optional

from hermes_cli.dotenv_parser import load_dotenv_dict

_ENV_REF_RE = re.compile(r"\$(?:\{([^}]+)\}|([A-Za-z_][A-Za-z0-9_]*))")
_PRIVATE_KEY_RE = re.compile(r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----")


class SshKeyEnvError(ValueError):
    """An SSH key reference could not be resolved or materialized."""


def _ref_name(inner: str) -> Optional[str]:
    text = inner.strip()
    if text.startswith("env:"):
        name = text[len("env:"):].strip()
        return name or None
    if ":" in text:
        return None
    return text or None


def resolve_env_refs(value: str, env: Mapping[str, str]) -> str:
    """Expand ``${VAR}``, ``${env:VAR}`` and ``$VAR``; fail loudly on a missing/empty value."""
    def replace(match: re.Match) -> str:
        inner = match.group(1)
        name = _ref_name(inner) if inner is not None else match.group(2)
        if not name:
            raise SshKeyEnvError(
                f'SSH key reference "${{{inner or ""}}}" uses an unsupported source; use ${{env:NAME}}.'
            )
        resolved = env.get(name)
        if resolved is None or not str(resolved).strip():
            raise SshKeyEnvError(
                f'SSH key environment variable "{name}" is not set. Add it to .env or the environment.'
            )
        return str(resolved)

    return _ENV_REF_RE.sub(replace, value)


def load_connection_env(
    root: Optional[Path] = None, *, environ: Optional[Mapping[str, str]] = None,
) -> dict[str, str]:
    """Process environment overlaid by the root Hermes home's ``.env`` (the same precedence as startup)."""
    env = dict(os.environ if environ is None else environ)
    if root is not None:
        env.update(load_dotenv_dict(Path(root) / ".env", lookup_env=env, override=True))
    return env


def _expand_home(path: str) -> str:
    if path == "~":
        return os.path.expanduser("~")
    if path.startswith("~/") or (os.name == "nt" and path.startswith("~\\")):
        return os.path.expanduser(path)
    return path


def is_private_key_material(value: str) -> bool:
    return bool(_PRIVATE_KEY_RE.search(value))


def _private_key_dir(root: Path) -> Path:
    key_dir = Path(root) / "desktop-ssh" / "keys"
    key_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
    try:
        st = os.lstat(key_dir)
    except OSError as exc:
        raise SshKeyEnvError("Cannot inspect the Hermes SSH key directory.") from exc
    owner_ok = os.name == "nt" or st.st_uid == os.getuid()
    unsafe = stat.S_ISLNK(st.st_mode) or not stat.S_ISDIR(st.st_mode) or not owner_ok
    if unsafe:  # windows-footgun: ok — POSIX SSH transport
        raise SshKeyEnvError("The Hermes SSH key directory must be a real directory owned by this user.")
    if st.st_mode & 0o077:
        try:
            os.chmod(key_dir, 0o700)
        except OSError:
            pass
    return key_dir


def materialize_private_key(material: str, root: Path) -> str:
    """Write private-key text to a deterministic 0600 file under the Hermes home."""
    text = material.replace("\r\n", "\n").replace("\r", "\n").strip() + "\n"
    digest = hashlib.sha256(text.encode("utf-8")).hexdigest()
    key_dir = _private_key_dir(root)
    target = key_dir / f"env-key-{digest}.key"
    try:
        if target.exists() and target.read_text(encoding="utf-8") == text:
            try:
                os.chmod(target, 0o600)
            except OSError:
                pass
            return str(target)
    except OSError:
        pass
    try:
        fd, staged = tempfile.mkstemp(dir=key_dir, prefix=".env-key-")
        try:
            with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as stream:
                stream.write(text)
            os.chmod(staged, 0o600)
            os.replace(staged, target)
        finally:
            Path(staged).unlink(missing_ok=True)
    except OSError as exc:
        raise SshKeyEnvError("Cannot write the SSH private key from .env to a private file.") from exc
    return str(target)


def resolve_ssh_key_path(
    raw: Any, *, root: Optional[Path] = None, env: Optional[Mapping[str, str]] = None,
) -> str:
    """Resolve one connection's ``keyPath`` reference to the path passed to ``ssh -i``."""
    reference = str(raw or "").strip()
    if not reference:
        return ""
    if "$" in reference:
        if root is not None:
            lookup = load_connection_env(root, environ=env)
        else:
            lookup = dict(os.environ if env is None else env)
        resolved = resolve_env_refs(reference, lookup)
    else:
        resolved = reference
    if is_private_key_material(resolved):
        if root is None:
            raise SshKeyEnvError("Cannot materialize an SSH private key from .env without a Hermes home.")
        return materialize_private_key(resolved, Path(root))
    return _expand_home(resolved.strip())


def resolve_connection_key_path(connection: Mapping[str, Any], root: Optional[Path] = None) -> str:
    return resolve_ssh_key_path(connection.get("keyPath"), root=root)
