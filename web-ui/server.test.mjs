import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { clashUrls, isLocalAddress } from '../scripts/serve-clash.mjs'
import { createConfigServer, startWebUI } from './server.mjs'
import { detectLocale, localizeDiagnostic, translate } from './src/shared/messages.mjs'

test('detects supported browser locales in preference order', () => {
  assert.equal(detectLocale(['es-ES', 'zh-TW', 'en']), 'zh-Hant')
  assert.equal(detectLocale(['zh-HK']), 'zh-Hant')
  assert.equal(detectLocale(['zh-Hant-CN']), 'zh-Hant')
  assert.equal(detectLocale(['zh-Hans-TW']), 'zh-Hans')
  assert.equal(detectLocale(['zh-CN', 'en']), 'zh-Hans')
  assert.equal(detectLocale(['en-GB', 'zh-TW']), 'en')
  assert.equal(detectLocale(['not_a_locale', 'ja-JP']), 'en')
})

test('translates labels and diagnostics without changing configuration data', () => {
  assert.equal(translate('en', 'Save configuration'), 'Save configuration')
  assert.equal(translate('zh-Hans', 'Edit {name}', { name: 'My VPS {name}' }), '编辑 My VPS {name}')
  assert.equal(translate('zh-Hant', 'Save configuration'), '儲存設定')
  assert.equal(translate('zh-Hant', 'CLASH_HOST_PINS'), 'CLASH_HOST_PINS')
  assert.equal(localizeDiagnostic('zh-Hant', 'vps[0].port must be an integer from 1 to 65535.'), 'vps[0].port 必須是 1 到 65535 之間的整數。')
  assert.match(localizeDiagnostic('zh-Hans', 'Generation failed. Check the profile settings or run npm run gen -- --ios in the terminal for details.'), /在终端运行 npm run gen -- --ios/)
})

test('Clash LAN access permits local IP ranges, not public ones', () => {
  for (const address of ['127.0.0.1', '192.168.0.2', '10.0.0.1', '172.31.0.1', '169.254.0.2', '100.64.1.1', '::ffff:192.168.0.2', 'fd00::1', '::1']) {
    assert.equal(isLocalAddress(address), true, address)
  }
  for (const address of ['8.8.8.8', '172.32.0.1', '100.128.0.1', '2001:db8::1', 'invalid']) {
    assert.equal(isLocalAddress(address), false, address)
  }
})

test('advertises the physical LAN instead of loopback, link-local or virtual interfaces', () => {
  const iface = (address, internal = false) => [{ address, internal, family: 'IPv4' }]
  const interfaces = { lo0: iface('127.0.0.1', true), en23: iface('169.254.1.2'), bridge100: iface('192.168.252.1'), en1: iface('192.168.0.33') }
  assert.equal(clashUrls('0.0.0.0', 8890, { lanOnly: true, interfaces })[0], 'http://192.168.0.33:8890/Clash.yaml')
  assert.deepEqual(clashUrls('127.0.0.1', 8890, { lanOnly: true, interfaces }), [])
})

test('starts a LAN Clash listener alongside the local-only editor and serves the current output', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'surge-clash-lan-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const configPath = join(directory, 'conf-gen.json')
  const { editor, clash } = await startWebUI({ editorPort: 0, profilePort: 0, configPath })
  t.after(() => Promise.all([editor, clash].map(server => new Promise(resolve => server.close(resolve)))))
  assert.equal(editor.address().address, '127.0.0.1')
  assert.equal(clash.address().address, '0.0.0.0')
  const base = `http://127.0.0.1:${clash.address().port}`
  const statusUrl = `http://127.0.0.1:${editor.address().port}/api/clash-status`
  assert.equal((await fetch(statusUrl)).status, 403)
  const status = await (await fetch(statusUrl, { headers: { 'x-surge-config': '1' } })).json()
  assert.equal(status.running, true)
  assert.equal(status.lanUrl, clashUrls('0.0.0.0', clash.address().port, { lanOnly: true })[0] ?? null)
  for (const path of ['/api/clash-status', '/api/config', '/conf-gen.json', '/.backups/saved.json']) {
    assert.equal((await fetch(`${base}${path}`)).status, 404)
  }
  assert.equal((await fetch(`${base}/Clash.yaml`, { method: 'POST' })).status, 405)
  const first = join(directory, 'first')
  await writeFile(configPath, JSON.stringify({ outDir: first }))
  assert.equal((await fetch(`${base}/Clash.yaml`)).status, 503)
  await mkdir(first)
  await writeFile(join(first, 'Clash.yaml'), 'proxies: []\n')
  const profile = await fetch(`${base}/Clash.yaml`)
  assert.equal(profile.status, 200)
  assert.equal(profile.headers.get('cache-control'), 'no-store')
  assert.equal(await profile.text(), 'proxies: []\n')
  const head = await fetch(`${base}/Clash.yaml`, { method: 'HEAD' })
  assert.equal(head.status, 200)
  assert.equal(await head.text(), '')
  await writeFile(join(first, 'Clash.yaml'), 'port: 7890\n')
  assert.equal(await (await fetch(`${base}/Clash.yaml`)).text(), 'port: 7890\n')
  const next = join(directory, 'next')
  await mkdir(next)
  await writeFile(join(next, 'Clash.yaml'), 'port: 7891\n')
  await writeFile(configPath, JSON.stringify({ outDir: next }))
  assert.equal(await (await fetch(`${base}/Clash.yaml`)).text(), 'port: 7891\n')
  await assert.rejects(startWebUI({ editorPort: 0, profilePort: clash.address().port }), /CLASH_PORT/)
})

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'surge-config-ui-'))
  const configPath = join(directory, 'conf-gen.json')
  const frontendDir = join(directory, 'frontend')
  const server = createConfigServer({ configPath, frontendDir }).listen(0, '127.0.0.1')
  t.after(async () => {
    await new Promise(resolve => server.close(resolve))
    await rm(directory, { recursive: true, force: true })
  })
  await once(server, 'listening')
  const base = `http://127.0.0.1:${server.address().port}`
  const api = (method = 'GET', body, endpoint = '/api/config') => fetch(`${base}${endpoint}`, {
    method,
    headers: { 'x-surge-config': '1', 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { base, api, configPath, directory, frontendDir, generate: body => api('POST', body, '/api/generate') }
}

test('loads defaults without creating a file and saves a private, round-trippable config', async t => {
  const { api, configPath, directory } = await fixture(t)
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
  await assert.rejects(stat(join(directory, '.backups')), { code: 'ENOENT' })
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
  const { base, api, configPath, frontendDir } = await fixture(t)
  const headers = { 'x-surge-config': '1' }
  assert.equal((await fetch(`${base}/api/config`)).status, 403)
  assert.deepEqual(await (await api('GET', undefined, '/api/clash-status')).json(), { running: false, lanUrl: null })
  assert.equal((await fetch(`${base}/api/config`, { headers: { ...headers, Origin: 'https://example.net' } })).status, 403)
  assert.equal((await fetch(`${base}/conf-gen.json`)).status, 404)
  assert.equal((await fetch(base)).status, 503)
  await mkdir(join(frontendDir, 'assets'), { recursive: true })
  await writeFile(join(frontendDir, 'index.html'), '<div id="root"></div>')
  await writeFile(join(frontendDir, 'assets', 'index-test.js'), 'void 0')
  for (const path of ['/', '/settings?test=1']) {
    const page = await fetch(`${base}${path}`)
    assert.equal(page.status, 200)
    assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/)
    assert.match(await page.text(), /id="root"/)
  }
  assert.match((await fetch(`${base}/assets/index-test.js`)).headers.get('content-type'), /text\/javascript/)
  assert.equal((await fetch(`${base}/src/app/App.jsx`)).status, 404)
  assert.equal((await fetch(`${base}/assets/%2e%2e%2fconf-gen.json`)).status, 404)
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

test('writes a distinct private backup of the previous bytes before each overwrite', async t => {
  const { api, configPath, directory, base } = await fixture(t)
  const existing = Buffer.from('{ "relayGroup": "Original" }\r\n')
  await writeFile(configPath, existing)
  const backupDir = join(directory, '.backups')
  let previous = existing
  for (const relayGroup of ['First edit', 'Second edit']) {
    const before = await readdir(backupDir).catch(error => error.code === 'ENOENT' ? [] : Promise.reject(error))
    const { revision } = await (await api()).json()
    assert.equal((await api('PUT', { revision, config: { relayGroup } })).status, 200)
    const added = (await readdir(backupDir)).filter(name => !before.includes(name))
    assert.equal(added.length, 1)
    assert.match(added[0], /^conf-gen-.*\.json$/)
    const backup = join(backupDir, added[0])
    assert.deepEqual(await readFile(backup), previous)
    assert.equal((await stat(backup)).mode & 0o777, 0o600)
    assert.equal((await fetch(`${base}/.backups/${added[0]}`)).status, 404)
    previous = await readFile(configPath)
  }
  assert.equal((await stat(backupDir)).mode & 0o777, 0o700)
})

test('refuses to overwrite the configuration when the backup cannot be written', async t => {
  const { api, configPath, directory } = await fixture(t)
  await writeFile(configPath, '{}\n')
  await writeFile(join(directory, '.backups'), 'not a directory')
  const { revision } = await (await api()).json()
  const response = await api('PUT', { revision, config: { relayGroup: 'Not saved' } })
  assert.equal(response.status, 500)
  assert.match((await response.json()).error, /Could not back up/)
  assert.equal(await readFile(configPath, 'utf8'), '{}\n')
})

async function exampleConfig() {
  return JSON.parse(await readFile(new URL('../conf-gen.example.json', import.meta.url), 'utf8'))
}

test('combines legacy host pins in both profiles and stores a single shared variable', async t => {
  const { api, configPath, directory, generate } = await fixture(t)
  const config = await exampleConfig()
  config.outDir = join(directory, 'shared-hosts')
  delete config.vars.HOST_PINS
  config.vars.IOS_HOST_PINS = 'ios-only.example = 192.0.2.10\ncommon.example = 192.0.2.12'
  config.vars.CLASH_HOST_PINS = 'COMMON.example = 192.0.2.12\nclash-only.example = 192.0.2.14'
  await writeFile(configPath, JSON.stringify(config))
  const { revision } = await (await api()).json()
  assert.equal((await generate({ profiles: ['ios', 'clash'], sync: false, revision })).status, 200)
  const ios = await readFile(join(config.outDir, 'Surge-iOS.conf'), 'utf8')
  const clash = await readFile(join(config.outDir, 'Clash.yaml'), 'utf8')
  for (const [host, ip] of [['ios-only.example', '192.0.2.10'], ['common.example', '192.0.2.12'], ['clash-only.example', '192.0.2.14']]) {
    assert.ok(ios.includes(`${host} = ${ip}`))
    assert.ok(clash.includes(`"${host}": "${ip}"`))
  }
  assert.doesNotMatch(ios + clash, /COMMON\.example/)
  const conflict = { ...config, vars: { ...config.vars, CLASH_HOST_PINS: 'common.example = 192.0.2.19' } }
  const invalid = await api('PUT', { config: conflict, revision })
  assert.equal(invalid.status, 422)
  assert.match((await invalid.json()).error, /conflicts with another address/)
  assert.equal((await api('PUT', { config, revision })).status, 200)
  const saved = JSON.parse(await readFile(configPath, 'utf8'))
  assert.equal(saved.vars.HOST_PINS, 'ios-only.example = 192.0.2.10\ncommon.example = 192.0.2.12\nclash-only.example = 192.0.2.14')
  assert.equal(Object.hasOwn(saved.vars, 'IOS_HOST_PINS'), false)
  assert.equal(Object.hasOwn(saved.vars, 'CLASH_HOST_PINS'), false)
  assert.equal(saved.vars.SURGE_API_KEY, config.vars.SURGE_API_KEY)
})

test('Surge 6.13 retains Mac lockdown and supports per-platform Tailscale DNS', async t => {
  const { api, configPath, directory, generate } = await fixture(t)
  const config = await exampleConfig()
  config.outDir = join(directory, 'surge')
  async function render(dnsServer) {
    config.macminitw.tailscale.dnsServer = dnsServer
    await writeFile(configPath, JSON.stringify(config))
    const { revision } = await (await api()).json()
    assert.equal((await generate({ profiles: ['ios', 'macos'], sync: false, revision })).status, 200)
    return Promise.all(['Surge-Macos.conf', 'Surge-iOS.conf', 'Shared.ini'].map(name =>
      readFile(join(config.outDir, name), 'utf8')))
  }
  const tailnet = text => text.split('[Tailscale personal]')[1].split('\n[')[0]
  const [mac, ios, shared] = await render({ macos: ['1.1.1.1', '8.8.8.8'] })
  assert.match(mac, /^vif-lockdown = true$/m)
  assert.doesNotMatch(ios, /vif-lockdown/)
  for (const profile of [mac, ios]) {
    assert.doesNotMatch(profile, /^loglevel\s*=/m)
    assert.match(profile, /^internet-test-url = https:\/\//m)
    assert.match(profile, /^proxy-test-url = https:\/\//m)
  }
  assert.match(shared, /^Proxy = select, "Auto - Smart", "Auto - UrlTest",/m)
  assert.match(shared, /^Auto - UrlTest = url-test, .*url=https:\/\//m)
  assert.match(tailnet(mac), /^dns-server = 1\.1\.1\.1, 8\.8\.8\.8$/m)
  assert.doesNotMatch(tailnet(ios), /^dns-server =/m)
  const [sharedMac, sharedIos] = await render(['192.0.2.1', '192.0.2.2'])
  for (const profile of [sharedMac, sharedIos]) {
    assert.match(tailnet(profile), /^dns-server = 192\.0\.2\.1, 192\.0\.2\.2$/m)
  }
})

test('renders the selected profiles from the saved revision and honors outDir', async t => {
  const { api, base, configPath, directory, generate } = await fixture(t)
  const options = { profiles: ['macos', 'ios', 'clash'], sync: false, revision: null }
  assert.equal((await generate(options)).status, 409)
  const config = await exampleConfig()
  config.outDir = join(directory, 'all')
  await writeFile(configPath, JSON.stringify(config))
  options.revision = (await (await api()).json()).revision
  assert.equal((await fetch(`${base}/api/generate`, { method: 'POST' })).status, 403)
  assert.equal((await generate({ ...options, revision: 'stale' })).status, 409)
  assert.equal((await generate({ ...options, profiles: ['--out'] })).status, 422)
  assert.equal((await generate({ ...options, profiles: ['clash'], sync: true })).status, 422)
  assert.deepEqual(await (await generate(options)).json(), { profiles: options.profiles, synced: false })
  assert.deepEqual((await readdir(config.outDir)).sort(), ['Clash.yaml', 'Rules', 'Shared.ini', 'Surge-Macos.conf', 'Surge-iOS.conf'].sort())
  const surge = await readFile(join(config.outDir, 'Shared.ini'), 'utf8')
  const clash = await readFile(join(config.outDir, 'Clash.yaml'), 'utf8')
  assert.match(surge, /^Crypto = select, Direct, Proxy, "My VPS 1"/m)
  assert.match(surge, /^RULE-SET,Rules\/Crypto\.list,Crypto,extended-matching$/m)
  assert.match(surge, /^RULE-SET,Rules\/PayPal\.list,Finance,extended-matching$/m)
  assert.match(clash, /name: "Crypto"\n    type: select\n    proxies: \["DIRECT", "Proxy", "My VPS 1"/)
  assert.match(clash, /Crypto:\n    type: inline\n    behavior: classical\n    payload:/)
  const crypto = await readFile(new URL('../Rules/Crypto.list', import.meta.url), 'utf8')
  for (const domain of [
    'bybit.com', 'bybit.eu', 'bytick.com', 'bybitgeorgia.ge', 'byapps.net', 'bybit.biz', 'byd3c3.com',
    'byabcde.com', 'byapis.com', 'bybdc6.com', 'bycbe.com', 'bycsi.com', 'bymj.io', 'byhkbit.com',
  ]) {
    assert.ok(crypto.split('\n').includes(`DOMAIN-SUFFIX,${domain}`))
    assert.ok(clash.includes(`"DOMAIN-SUFFIX,${domain}"`))
  }
  assert.ok(crypto.split('\n').includes('DOMAIN-KEYWORD,bybit'))
  assert.ok(clash.includes('"DOMAIN-KEYWORD,bybit"'))
  assert.match(clash, /^  - RULE-SET,Crypto,Crypto$/m)
  assert.match(clash, /^  - RULE-SET,PayPal,Finance$/m)
  assert.doesNotMatch(clash, /RULE-SET,Crypto,Finance/)

  config.outDir = join(directory, 'ios-and-clash')
  await writeFile(configPath, JSON.stringify(config))
  const { revision } = await (await api()).json()
  assert.equal((await generate({ profiles: ['ios', 'clash'], sync: false, revision })).status, 200)
  assert.deepEqual((await readdir(config.outDir)).sort(), ['Clash.yaml', 'Rules', 'Shared.ini', 'Surge-iOS.conf'].sort())
})

test('Clash routes general DoH via a static node without changing bootstrap or DIRECT DNS', async t => {
  const { api, configPath, directory, generate } = await fixture(t)
  const config = await exampleConfig()
  config.outDir = join(directory, 'rendered')
  config.clashDnsVia = 'My VPS 1'
  config.subscriptions[0].testUrl = 'https://example.com/my-check'
  await writeFile(configPath, JSON.stringify(config))
  const { revision } = await (await api()).json()
  assert.equal((await generate({ profiles: ['clash'], sync: false, revision })).status, 200)
  const clash = await readFile(join(config.outDir, 'Clash.yaml'), 'utf8')
  assert.equal(clash.match(/#My%20VPS%201/g)?.length, 2)
  assert.ok(clash.includes('    - "https://1.1.1.1/dns-query#My%20VPS%201"\n    - "https://8.8.8.8/dns-query#My%20VPS%201"\n  nameserver-policy:'))
  assert.ok(clash.includes('      url: https://example.com/my-check'))
  assert.match(clash, /^  proxy-server-nameserver:\n    - https:\/\/223\.5\.5\.5\/dns-query$/m)
})

test('Clash routes only HTTP rule downloads through the configured proxy', async t => {
  const { api, configPath, directory, generate } = await fixture(t)
  const config = await exampleConfig()
  config.outDir = join(directory, 'rendered')
  delete config.clashRuleDownloadVia
  for (const expected of ['DIRECT', '"My VPS 1"']) {
    await writeFile(configPath, JSON.stringify(config))
    const { revision } = await (await api()).json()
    assert.equal((await generate({ profiles: ['clash'], sync: false, revision })).status, 200)
    const clash = await readFile(join(config.outDir, 'Clash.yaml'), 'utf8')
    const [before, rules] = clash.split('\nrule-providers:\n')
    assert.doesNotMatch(before, /^    proxy: "My VPS 1"$/m)
    const providers = rules.split('\nrules:')[0].split(/^  [\w-]+:$/m).slice(1)
    assert.ok(providers.some(p => p.includes('type: http')))
    for (const provider of providers) {
      const via = provider.match(/^    proxy: (.+)$/m)?.[1]
      assert.equal(via, provider.includes('type: http') ? expected : undefined)
    }
    config.clashRuleDownloadVia = 'My VPS 1'
  }
})

test('Clash preserves shared Surge group order and icons, including custom names and optional groups', async t => {
  const { api, configPath, directory, generate } = await fixture(t)
  const config = await exampleConfig()
  config.outDir = join(directory, 'rendered')
  config.relayGroup = 'First Hop'
  config.subscriptions[0].icon = 'https://example.com/feed.png'
  config.subscriptions[0].downloadVia = 'My VPS 1'
  await writeFile(configPath, JSON.stringify(config))
  const { revision } = await (await api()).json()
  assert.equal((await generate({ profiles: ['macos', 'clash'], sync: false, revision })).status, 200)
  const surge = await readFile(join(config.outDir, 'Shared.ini'), 'utf8')
  const clash = await readFile(join(config.outDir, 'Clash.yaml'), 'utf8')
  const selectors = surge.split('[Proxy Group]')[1].split('\n[')[0].split('\n')
    .filter(line => /^[^#\s].* = (?:select|url-test|smart),/.test(line))
    .map(line => [line.split(' = ')[0], line.match(/icon-url=([^,\s]+)/)?.[1]])
  const groups = clash.split('\nproxy-groups:\n')[1].split('\nrule-providers:')[0]
    .split(/^  - name: /m).slice(1).map(block => {
      const name = JSON.parse(block.split('\n')[0])
      const icons = [...block.matchAll(/^    icon: (.+)$/gm)]
      assert.ok(icons.length <= 1, `duplicate icon for ${name}`)
      return [name, icons.length ? JSON.parse(icons[0][1]) : undefined]
    })
  const names = new Set(groups.map(([name]) => name))
  for (const key of ['First Hop', 'Tailnet Peers', 'Anthropic 👑', 'Provider One', 'Auto - UrlTest']) assert.ok(names.has(key))
  assert.deepEqual(groups, selectors.filter(([name]) => names.has(name)))
  assert.match(clash, /^    proxy: "My VPS 1"$/m)
})

test('adds AI-only exits to opted-in groups without changing the default or engine scope', async t => {
  const { api, configPath, directory, generate } = await fixture(t)
  const config = await exampleConfig()
  config.outDir = join(directory, 'rendered')
  const node = { name: 'Fixture Residential', type: 'ss', server: 'relay.example.com', port: 443, aiOnly: true, relay: false, extraGroups: ['Google', 'Crypto'] }
  config.vps.push(node, { ...node, name: 'Fixture Surge Residential', engines: ['surge'] }, { ...node, name: 'Fixture Relay Only', relayOnly: true })
  await writeFile(configPath, JSON.stringify(config))
  const { revision } = await (await api()).json()
  assert.equal((await generate({ profiles: ['macos', 'clash'], sync: false, revision })).status, 200)

  const surge = await readFile(join(config.outDir, 'Shared.ini'), 'utf8')
  assert.match(surge, /^Google = select, Proxy, .*"Fixture Residential", "Fixture Surge Residential".*?, Block,/m)
  assert.match(surge, /^Crypto = select, Direct, Proxy, .*"Fixture Residential", "Fixture Surge Residential"/m)
  assert.doesNotMatch(surge, /^(?:Google|Crypto|Streaming|Slack) = .*Fixture Relay Only|^Streaming = .*Fixture Residential/m)
  assert.match(surge, /^Slack = select, Proxy, .*"Fixture Residential", "Fixture Surge Residential".*icon-url=/m)
  const clash = await readFile(join(config.outDir, 'Clash.yaml'), 'utf8')
  assert.match(clash, /name: "Google"\n    type: select\n    proxies: \["Proxy", .*"Fixture Residential".*?, "REJECT"\]/)
  assert.match(clash, /name: "Crypto"\n    type: select\n    proxies: \["DIRECT", "Proxy", .*"Fixture Residential"/)
  assert.doesNotMatch(clash, /Fixture Surge Residential|name: "Streaming"\n    type: select\n    proxies: .*Fixture Residential/)
  assert.match(clash, /name: "Slack"\n    type: select\n    proxies: \["Proxy", .*"Fixture Residential".*\]\n    icon:/)
  assert.doesNotMatch(clash, /name: "Slack"\n    type: select\n    proxies: .*Fixture Relay Only/)
})

test('renders dedicated VPS hops in Relay but not as exits', async t => {
  const { api, configPath, directory, generate } = await fixture(t)
  const config = await exampleConfig()
  config.outDir = join(directory, 'rendered')
  const hop = { name: 'Fixture First Hop', type: 'ss', server: 'relay.example.com', port: 443, relayOnly: true, aiOnly: true }
  const surgeHop = { ...hop, name: 'Fixture Surge Hop', engines: ['surge'] }
  config.vps.push(hop, surgeHop)
  await writeFile(configPath, JSON.stringify(config))
  const { revision } = await (await api()).json()
  assert.equal((await generate({ profiles: ['macos', 'clash'], sync: false, revision })).status, 200)

  const surge = await readFile(join(config.outDir, 'Shared.ini'), 'utf8')
  assert.match(surge, /^Fixture First Hop = ss, relay\.example\.com, 443$/m)
  assert.match(surge, /^Relay = select, Direct, "Fixture First Hop", "Fixture Surge Hop", include-other-group=/m)
  assert.equal(surge.match(/Fixture First Hop/g).length, 2)
  assert.equal(surge.match(/Fixture Surge Hop/g).length, 2)
  assert.match(surge, /^.+ = snell, .*underlying-proxy=Relay$/m)

  const clash = await readFile(join(config.outDir, 'Clash.yaml'), 'utf8')
  assert.match(clash, /  - name: "Fixture First Hop"\n    type: ss\n    server: relay\.example\.com\n    port: 443\n\n/)
  assert.match(clash, /  - name: "Relay"\n    type: select\n    proxies: \["DIRECT", "Fixture First Hop"\]\n    icon: [^\n]+\n    use: \[/)
  assert.equal(clash.match(/Fixture First Hop/g).length, 2)
  assert.doesNotMatch(clash, /Fixture Surge Hop/)
  assert.match(clash, /^    dialer-proxy: Relay$/m)
})

test('syncs selected Surge profiles without deleting the unselected platform', async t => {
  const { api, configPath, directory, generate } = await fixture(t)
  const config = await exampleConfig()
  config.outDir = join(directory, 'rendered')
  const cloud = join(directory, 'mock-icloud')
  const destination = join(cloud, 'test-profiles')
  const env = { SURGE_ICLOUD_DIR: cloud, SURGE_ICLOUD_SUBDIR: 'test-profiles' }
  const previousEnv = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]))
  Object.assign(process.env, env)
  t.after(() => {
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })
  await writeFile(configPath, JSON.stringify(config))
  const { revision } = await (await api()).json()
  const mac = { profiles: ['macos', 'clash'], sync: true, revision }
  const failed = await generate(mac)
  assert.equal(failed.status, 502)
  assert.match((await failed.json()).error, /generated locally, but iCloud sync failed/)
  await stat(join(config.outDir, 'Surge-Macos.conf'))

  await mkdir(destination, { recursive: true })
  await writeFile(join(destination, 'Surge-iOS.conf'), 'existing iOS profile')
  assert.deepEqual(await (await generate(mac)).json(), { profiles: mac.profiles, synced: true })
  assert.equal(await readFile(join(destination, 'Surge-iOS.conf'), 'utf8'), 'existing iOS profile')
  await assert.rejects(stat(join(destination, 'Clash.yaml')), { code: 'ENOENT' })
  const macContents = await readFile(join(destination, 'Surge-Macos.conf'))
  assert.equal((await generate({ profiles: ['ios'], sync: true, revision })).status, 200)
  assert.deepEqual(await readFile(join(destination, 'Surge-Macos.conf')), macContents)
  assert.notEqual(await readFile(join(destination, 'Surge-iOS.conf'), 'utf8'), 'existing iOS profile')
})
