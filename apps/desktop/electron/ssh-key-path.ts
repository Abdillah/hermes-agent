/**
 * Resolve a saved SSH connection's identity file reference.
 *
 * The registry keeps `keyPath` verbatim (so its route identity stays stable); at dial time it may
 * be a literal path, `~`-relative, or an environment reference (`${VAR}`, `${env:VAR}`, `$VAR`)
 * backed by the Hermes home's `.env` or the process environment. A value that is itself private
 * key text is written to a 0600 file under the Hermes home before `ssh -i` sees it.
 */

import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { resolveDesktopHermesHome } from './data-paths'

const ENV_REF_RE = /\$(?:\{([^}]+)\}|([A-Za-z_][A-Za-z0-9_]*))/g
const PRIVATE_KEY_RE = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/

interface SshKeyPathOptions {
  env?: NodeJS.ProcessEnv
  home?: string
  platform?: NodeJS.Platform
  hermesHome?: string
  fsModule?: typeof fs
}

interface DotenvEntry {
  name: string
  value: string
}

function isPrivateKeyMaterial(value: string): boolean {
  return PRIVATE_KEY_RE.test(value)
}

function parseDotenvText(contents = ''): DotenvEntry[] {
  const source = String(contents || '').replace(/^\uFEFF/, '')
  const entries: DotenvEntry[] = []
  const n = source.length
  let i = 0

  const skipLine = () => {
    while (i < n && source[i] !== '\n') {
      i += 1
    }

    if (i < n) {
      i += 1
    }
  }

  while (i < n) {
    while (i < n && (source[i] === ' ' || source[i] === '\t' || source[i] === '\r' || source[i] === '\n')) {
      i += 1
    }

    if (i >= n) {
      break
    }

    if (source[i] === '#') {
      skipLine()

      continue
    }

    if (source.slice(i, i + 6) === 'export' && /\s/.test(source[i + 6] || '')) {
      i += 6
      while (i < n && (source[i] === ' ' || source[i] === '\t')) {
        i += 1
      }
    }

    let name = ''
    while (i < n && /[A-Za-z0-9_.-]/.test(source[i])) {
      name += source[i]
      i += 1
    }

    while (i < n && (source[i] === ' ' || source[i] === '\t')) {
      i += 1
    }

    if (!name || source[i] !== '=') {
      skipLine()

      continue
    }

    i += 1
    while (i < n && (source[i] === ' ' || source[i] === '\t')) {
      i += 1
    }

    if (source[i] === '\n' || source[i] === undefined) {
      if (source[i] === '\n') {
        i += 1
      }

      entries.push({ name, value: '' })

      continue
    }

    const quote = source[i] === '"' || source[i] === "'" ? source[i] : ''

    if (quote) {
      i += 1
      let value = ''
      while (i < n) {
        const ch = source[i]
        i += 1
        if (ch === quote) {
          break
        }
        if (ch === '\\' && i < n) {
          const next = source[i]
          i += 1
          if (quote === '"') {
            const escapes: Record<string, string> = {
              n: '\n',
              r: '\r',
              t: '\t',
              '\\': '\\',
              '"': '"',
              $: '$'
            }
            value += escapes[next] ?? next
          } else if (next === "'" || next === '\\') {
            value += next
          } else {
            value += `\\${next}`
          }
        } else {
          value += ch
        }
      }
      while (i < n && source[i] !== '\n') {
        i += 1
      }
      if (i < n) {
        i += 1
      }
      entries.push({ name, value })

      continue
    }

    let value = ''
    while (i < n && source[i] !== '\n' && source[i] !== '\r') {
      if (source[i] === '#' && (value.length === 0 || /\s$/.test(value))) {
        break
      }
      value += source[i]
      i += 1
    }
    while (i < n && source[i] !== '\n') {
      i += 1
    }
    if (i < n) {
      i += 1
    }
    entries.push({ name, value: value.trim() })
  }

  return entries
}

function expandDotenvValue(value: string, env: Record<string, string>): string {
  return value.replace(
    /\$(?:\{([^}]+)\}|([A-Za-z_][A-Za-z0-9_]*))/g,
    (match, braced: string | undefined, plain: string | undefined) => {
      if (braced !== undefined) {
        const text = braced.trim()
        const defaultMatch = /^([A-Za-z_][A-Za-z0-9_]*)(?::-([\s\S]*))?$/.exec(text)
        if (!defaultMatch) {
          return match
        }
        const name = defaultMatch[1]
        const fallback = defaultMatch[2]
        const found = env[name]
        if (found !== undefined && found !== '') {
          return found
        }

        return fallback ?? ''
      }
      const found = plain ? env[plain] : undefined

      return found ?? ''
    }
  )
}

function resolveDotenvEntries(entries: DotenvEntry[], lookupEnv: NodeJS.ProcessEnv): Record<string, string> {
  const resolved: Record<string, string> = {}
  for (const entry of entries) {
    resolved[entry.name] = expandDotenvValue(entry.value, { ...lookupEnv, ...resolved } as Record<string, string>)
  }

  return resolved
}

function loadSshEnv({
  env = process.env,
  home = os.homedir(),
  platform = process.platform,
  hermesHome,
  fsModule = fs
}: SshKeyPathOptions = {}): Record<string, string> {
  const root = hermesHome || resolveDesktopHermesHome({ home, env, platform })
  let contents = ''
  try {
    contents = fsModule.readFileSync(path.join(root, '.env'), 'utf8')
  } catch {
    contents = ''
  }
  const entries = parseDotenvText(contents)
  return { ...(env as Record<string, string>), ...resolveDotenvEntries(entries, env) }
}

function resolveEnvRefs(value: string, env: Record<string, string>): string {
  return value.replace(ENV_REF_RE, (_match, braced: string | undefined, plain: string | undefined) => {
    const inner = braced === undefined ? undefined : braced.trim()
    let name = plain
    let unsupported = false
    if (inner !== undefined) {
      if (inner.startsWith('env:')) {
        name = inner.slice(4).trim()
      } else if (inner.includes(':')) {
        unsupported = true
      } else {
        name = inner
      }
    }
    if (unsupported || !name) {
      throw new Error(`SSH key reference "\${${inner || ''}}" uses an unsupported source; use \${env:NAME}.`)
    }
    const resolved = env[name]
    if (resolved === undefined || !String(resolved).trim()) {
      throw new Error(`SSH key environment variable "${name}" is not set. Add it to .env or the environment.`)
    }

    return String(resolved)
  })
}

function privateKeyDir(hermesHome: string, fsModule: typeof fs): string {
  const dir = path.join(hermesHome, 'desktop-ssh', 'keys')
  fsModule.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const st = fsModule.lstatSync(dir)
  const ownerOk = typeof process.getuid !== 'function' || st.uid === process.getuid()
  if (st.isSymbolicLink() || !st.isDirectory() || !ownerOk) {
    throw new Error('The Hermes SSH key directory must be a real directory owned by this user.')
  }
  if ((st.mode & 0o077) !== 0) {
    try {
      fsModule.chmodSync(dir, 0o700)
    } catch {
      void 0
    }
  }

  return dir
}

function materializePrivateKey(material: string, hermesHome: string, fsModule: typeof fs): string {
  const text = `${material.replace(/\r\n?/g, '\n').trim()}\n`
  const digest = crypto.createHash('sha256').update(text).digest('hex')
  const dir = privateKeyDir(hermesHome, fsModule)
  const target = path.join(dir, `env-key-${digest}.key`)
  let existing: null | string = null
  try {
    existing = fsModule.readFileSync(target, 'utf8')
  } catch {
    existing = null
  }
  if (existing === text) {
    try {
      fsModule.chmodSync(target, 0o600)
    } catch {
      void 0
    }

    return target
  }
  const staged = path.join(dir, `.env-key-${process.pid}-${crypto.randomBytes(6).toString('hex')}`)
  try {
    fsModule.writeFileSync(staged, text, { encoding: 'utf8', mode: 0o600 })
    try {
      fsModule.chmodSync(staged, 0o600)
    } catch {
      void 0
    }
    fsModule.renameSync(staged, target)
  } catch {
    try {
      fsModule.unlinkSync(staged)
    } catch {
      void 0
    }
    throw new Error('Cannot write the SSH private key from .env to a private file.')
  }

  return target
}

function resolveSshKeyPath(raw: unknown, options: SshKeyPathOptions = {}): string {
  const reference = String(raw || '').trim()
  if (!reference) {
    return ''
  }
  const env = options.env || process.env
  const home = options.home || os.homedir()
  const fsModule = options.fsModule || fs
  const referenceEnv = reference.includes('$') ? loadSshEnv({ ...options, env, home }) : (env as Record<string, string>)
  const resolved = reference.includes('$') ? resolveEnvRefs(reference, referenceEnv) : reference
  if (isPrivateKeyMaterial(resolved)) {
    const root =
      options.hermesHome || resolveDesktopHermesHome({ home, env, platform: options.platform || process.platform })
    return materializePrivateKey(resolved, root, fsModule)
  }
  const trimmed = resolved.trim()
  if (trimmed === '~') {
    return home
  }
  if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    return path.join(home, trimmed.slice(2))
  }

  return trimmed
}

export { loadSshEnv, parseDotenvText, resolveEnvRefs, resolveSshKeyPath }
