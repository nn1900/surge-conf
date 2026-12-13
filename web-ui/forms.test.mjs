import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { entryModel, optionRow, readEntry, readOptions, readSettings, settingsModel, vpsConnections } from './src/features/profiles/forms.mjs'

const example = () => JSON.parse(readFileSync(new URL('../conf-gen.example.json', import.meta.url), 'utf8'))

test('VPS relay-only checkbox saves a boolean without changing other fields', () => {
  const node = example().vps[0]
  const model = entryModel('vps', node)
  assert.equal(model.input.relayOnly, false)
  assert.deepEqual(readEntry('vps', model), node)
  model.input.relayOnly = true
  const relay = readEntry('vps', model)
  assert.deepEqual(relay, { ...node, relayOnly: true })
  const edit = entryModel('vps', relay)
  assert.equal(edit.input.relayOnly, true)
  edit.input.relayOnly = false
  assert.deepEqual(readEntry('vps', edit), { ...node, relayOnly: false })
})

test('entry and profile forms round-trip the example, including nested and custom values', () => {
  const config = example()
  config.macminitw.via.custom = true
  config.macminitw.nodes[0].params.nested = { list: [1, true, '', null, { a: false }] }
  config.subscriptions[0].custom = 'keep me'
  for (const section of ['vps', 'subscriptions']) {
    for (const entry of config[section]) assert.deepEqual(readEntry(section, entryModel(section, entry)), entry)
  }
  assert.deepEqual(readSettings(settingsModel(config), config), config)
})

test('shows and edits the per-engine VPS endpoints without changing engine-specific credentials', () => {
  const config = example()
  const proxy = { ...config.vps[0], type: 'vless', port: 443, surgeType: 'anytls', surgeServer: '2001:db8::1', surgePort: 8443,
    surgeParams: { password: 'example only', sni: 'test.example' }, clashOnly: true }
  assert.deepEqual(vpsConnections(proxy), {
    surge: { enabled: true, protocol: 'anytls', address: '[2001:db8::1]:8443' },
    clash: { enabled: true, protocol: 'vless', address: `${proxy.server}:443` },
  })
  assert.equal(vpsConnections({ ...proxy, engines: ['surge'] }).clash.enabled, false)
  const model = entryModel('vps', proxy)
  assert.deepEqual(readEntry('vps', model), proxy)
  model.input.surgePort = '8444'
  assert.deepEqual(readEntry('vps', model), { ...proxy, surgePort: 8444 })
  model.input.surgePort = ''
  assert.equal(Object.hasOwn(readEntry('vps', model), 'surgePort'), false)
  model.input.surgePort = '70000'
  assert.throws(() => readEntry('vps', model), /65535/)
})

test('profile form merges legacy pins and protects existing VPS hop references', () => {
  const config = example()
  delete config.vars.HOST_PINS
  config.vars.IOS_HOST_PINS = 'example.test = 192.0.2.10'
  config.vars.CLASH_HOST_PINS = 'example.test = 192.0.2.10\nother.test = 192.0.2.11'
  const model = settingsModel(config)
  const next = readSettings(model, config)
  assert.deepEqual(Object.keys(next.vars).sort(), ['CLASH_SECRET', 'HOST_PINS', 'SURGE_API_KEY'])
  assert.equal(next.vars.HOST_PINS, config.vars.CLASH_HOST_PINS)
  assert.throws(() => readSettings(model, { ...config, vps: [] }), /Choose an existing VPS/)
})

test('option forms reject empty and duplicate property names, missing numbers, and preserve special keys', () => {
  assert.throws(() => readOptions([optionRow('')], 'Test'), /enter a name/)
  assert.throws(() => readOptions([optionRow('same', true), optionRow('same', false)], 'Test'), /only once/)
  assert.throws(() => readOptions([{ ...optionRow('count'), option: { kind: 'number', value: '' } }], 'Test'), /enter a number/)
  const result = readOptions([optionRow('__proto__', { custom: true })], 'Test')
  assert.equal(Object.hasOwn(result, '__proto__'), true)
  assert.equal(Object.getPrototypeOf(result), Object.prototype)
})
