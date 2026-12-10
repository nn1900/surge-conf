import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createConfigServer } from './server.mjs'

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'surge-config-ui-'))
  const configPath = join(directory, 'conf-gen.json')
  const server = createConfigServer({ configPath }).listen(0, '127.0.0.1')
  t.after(async () => {
    await new Promise(resolve => server.close(resolve))
    await rm(directory, { recursive: true, force: true })
  })
  await once(server, 'listening')
  const base = `http://127.0.0.1:${server.address().port}`
  const api = (method = 'GET', body) => fetch(`${base}/api/config`, {
    method,
    headers: { 'x-surge-config': '1', 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { base, api, configPath }
}

test('loads defaults without creating a file and saves a private, round-trippable config', async t => {
  const { api, configPath } = await fixture(t)
  const { config, revision } = await (await api()).json()
  assert.equal(revision, null)
  assert.deepEqual(config.vps, [])
  assert.ok(config.forbid.length > 0)
  await assert.rejects(stat(configPath), { code: 'ENOENT' })
  config.vps.push({ name: 'Test node', type: 'ss', server: '192.0.2.1', port: 443, extra: { preserved: true } })
  config.subscriptions.push({ name: 'Test feed', surge: 'https://example.net/surge', clash: 'https://example.net/clash' })
  config.custom = { preserve: [true, '', 12] }
  const response = await api('PUT', { config, revision })
  assert.equal(response.status, 200)
  const written = await response.json()
  assert.equal((await stat(configPath)).mode & 0o777, 0o600)
  assert.deepEqual(JSON.parse(await readFile(configPath, 'utf8')), config)
  assert.deepEqual(await (await api()).json(), { config, revision: written.revision })
})

test('rejects invalid edits and preserves external changes', async t => {
  const { api, configPath } = await fixture(t)
  await writeFile(configPath, '{}\n')
  const { revision } = await (await api()).json()
  const invalid = await api('PUT', { revision, config: { vps: [{ name: 'Test', type: 'ss', server: 'host', port: 70000 }] } })
  assert.equal(invalid.status, 422)
  assert.match((await invalid.json()).error, /vps\[0\]\.port/)
  assert.equal(await readFile(configPath, 'utf8'), '{}\n')
  const external = '{"relayGroup":"External edit"}\n'
  await writeFile(configPath, external)
  assert.equal((await api('PUT', { revision, config: { relayGroup: 'My edit' } })).status, 409)
  assert.equal(await readFile(configPath, 'utf8'), external)
})

test('restricts file access to the local editor and serves only allowlisted assets', async t => {
  const { base, api, configPath } = await fixture(t)
  const headers = { 'x-surge-config': '1' }
  assert.equal((await fetch(`${base}/api/config`)).status, 403)
  assert.equal((await fetch(`${base}/api/config`, { headers: { ...headers, Origin: 'https://example.net' } })).status, 403)
  assert.equal((await fetch(`${base}/conf-gen.json`)).status, 404)
  const page = await fetch(base)
  assert.equal(page.status, 200)
  assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/)
  await writeFile(configPath, '{ "credential": "never echo this",')
  const malformed = await api()
  assert.equal(malformed.status, 422)
  assert.doesNotMatch(await malformed.text(), /never echo this/)
})

test('accepts the tracked example and local configuration schema extensions', async t => {
  const { api } = await fixture(t)
  const config = JSON.parse(await readFile(new URL('../conf-gen.example.json', import.meta.url), 'utf8'))
  config.subscriptions[0].clashFilter = '(?i)tokyo'
  config.macminitw.customSetting = true
  assert.equal((await api('PUT', { revision: null, config })).status, 200)
})
