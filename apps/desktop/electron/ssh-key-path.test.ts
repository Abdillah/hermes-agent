import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, test, vi } from 'vitest'

import { SshConnection } from './ssh-connection'
import { parseDotenvText, resolveEnvRefs, resolveSshKeyPath } from './ssh-key-path'

const PEM = [
  '-----BEGIN OPENSSH PRIVATE KEY-----',
  'AAAABBBBCCCCDDDDEEEEFFFFGGGGHHHH',
  '-----END OPENSSH PRIVATE KEY-----'
].join('\n')

function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'hermes-ssh-key-'))
}

afterEach(() => {
  vi.unstubAllEnvs()
})

test('parseDotenvText reads paths, export, comments, and multiline quoted key text', () => {
  const entries = parseDotenvText(
    [
      '# comment',
      'MY_KEY=/keys/from-dotenv',
      'export OTHER="~/.ssh/id_ed25519" # trailing comment',
      `PRIVATE_KEY="${PEM}"`,
      'COMPOSED=${MY_KEY}.pub'
    ].join('\n')
  )

  assert.deepEqual(
    entries.find(entry => entry.name === 'MY_KEY'),
    { name: 'MY_KEY', value: '/keys/from-dotenv' }
  )
  assert.equal(entries.find(entry => entry.name === 'OTHER')?.value, '~/.ssh/id_ed25519')
  assert.equal(entries.find(entry => entry.name === 'PRIVATE_KEY')?.value, PEM)
  assert.equal(entries.find(entry => entry.name === 'COMPOSED')?.value, '${MY_KEY}.pub')
})

test('resolveEnvRefs supports ${VAR}, ${env:VAR}, and $VAR and rejects missing values', () => {
  const env = { MY_KEY: '/keys/id' }
  assert.equal(resolveEnvRefs('${MY_KEY}', env), '/keys/id')
  assert.equal(resolveEnvRefs('${env:MY_KEY}', env), '/keys/id')
  assert.equal(resolveEnvRefs('$MY_KEY', env), '/keys/id')
  assert.equal(resolveEnvRefs('/literal/key', env), '/literal/key')
  assert.throws(() => resolveEnvRefs('${MISSING_KEY}', env), /MISSING_KEY/)
  assert.throws(() => resolveEnvRefs('${EMPTY_KEY}', { EMPTY_KEY: ' ' }), /EMPTY_KEY/)
  assert.throws(() => resolveEnvRefs('${bitwarden:MY_KEY}', env), /unsupported source/)
})

test('dotenv overrides the process environment and expands templates in it', () => {
  const root = tempDir()
  fs.writeFileSync(path.join(root, '.env'), 'MY_KEY=/keys/from-dotenv\nBASE=/keys\nCOMPOSED=${BASE}/composed\n', 'utf8')
  const env = { MY_KEY: '/keys/from-process' }
  assert.equal(resolveSshKeyPath('${MY_KEY}', { hermesHome: root, env }), '/keys/from-dotenv')
  assert.equal(resolveSshKeyPath('${COMPOSED}', { hermesHome: root, env: {} }), '/keys/composed')
})

test('tilde references expand against the home directory', () => {
  const home = tempDir()
  assert.equal(
    resolveSshKeyPath('~/.ssh/hermes_ed25519', { env: {}, home, platform: 'linux' }),
    path.join(home, '.ssh', 'hermes_ed25519')
  )
  assert.equal(
    resolveSshKeyPath('${KEY}', { env: { KEY: '~/.ssh/hermes_ed25519' }, home, platform: 'linux' }),
    path.join(home, '.ssh', 'hermes_ed25519')
  )
})

test('private key text from .env is materialized to a private deterministic file', () => {
  const root = tempDir()
  const env = { PRIVATE_KEY: PEM }
  const keyPath = resolveSshKeyPath('${PRIVATE_KEY}', { env, hermesHome: root, platform: 'linux' })
  const keyFile = path.join(root, 'desktop-ssh', 'keys')

  assert.equal(path.dirname(keyPath), keyFile)
  assert.equal(fs.readFileSync(keyPath, 'utf8'), `${PEM}\n`)
  assert.equal(fs.statSync(keyPath).mode & 0o777, 0o600)
  assert.equal(fs.statSync(keyFile).mode & 0o777, 0o700)
  assert.equal(resolveSshKeyPath('${PRIVATE_KEY}', { env, hermesHome: root, platform: 'linux' }), keyPath)
  assert.notEqual(
    resolveSshKeyPath('${PRIVATE_KEY}', {
      env: { PRIVATE_KEY: PEM.replace('AAAA', 'ZZZZ') },
      hermesHome: root,
      platform: 'linux'
    }),
    keyPath
  )
})

test('SshConnection resolves a .env keyPath reference before building ssh arguments', () => {
  const root = tempDir()
  fs.writeFileSync(path.join(root, '.env'), 'MY_SSH_KEY=/keys/from-dotenv\n', 'utf8')
  vi.stubEnv('HERMES_HOME', root)
  const conn = new SshConnection({ host: 'box', keyPath: '${MY_SSH_KEY}' }, { mux: false })
  assert.equal(conn.keyPath, '/keys/from-dotenv')
})
