import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

const cwd = new URL('../', import.meta.url)

// Exercise the real CLI in check mode with synthetic macOS command output.
// Never invoke sudo, change PF or require an installed VPN client.
const fixture = `
uname() { echo Darwin; }
networksetup() { echo 'Device: en1'; }
pfctl() { [ "$3" = -nf ] && wc -c >/dev/null; }
pgrep() { [ "$1 $2" = '-x Surge' ]; }
scutil() {
    case "$2" in
        list) echo '* (Connected) ABC VPN (com.nssurge.surge-mac) "Surge"';;
        status) printf 'Connected\\nInterfaceName : utun4\\n';;
    esac
}
route() {
    if [ "$3" = 1.1.1.1 ]; then echo 'interface: utun4'; else echo "interface: $SECOND"; fi
    echo "flags: <$FLAGS>"
}
netstat() {
    echo 'kctl 0 0 1 2 3 4 other:10 0 0 0 0 0 0 0 0 4 5 com.apple.net.utun_control'
    echo "kctl 0 0 1 2 3 4 truncated:42 0 0 0 0 0 0 0 0 $UNIT 5 com.apple.net.utun_control"
}
ps() { [ "$2" = 42 ] && echo "/Applications/Client App.app/Contents/MacOS/$OWNER"; }
. ./scripts/setup-fail-close.sh
`

function check(args, overrides = {}) {
  return spawnSync('/bin/sh', ['-c', fixture, 'guard', 'check', '--interface', 'en1', ...args], {
    cwd, encoding: 'utf8',
    env: { OWNER: 'verge-mihomo', SECOND: 'utun4', FLAGS: 'UP', UNIT: '5', ...overrides },
  })
}

test('Surge remains the default; Clash verifies the kernel socket owner', () => {
  assert.match(check([]).stdout, /surge: online \(utun4\)/)
  for (const owner of ['verge-mihomo', 'verge-mihomo-alpha', 'mihomo', 'FlClashCore']) {
    assert.match(check(['--engine', 'clash'], { OWNER: owner }).stdout, /clash: online \(utun4\)/)
  }
  assert.notEqual(check(['--engine', 'other']).status, 0)
  assert.notEqual(check(['--engine', 'surge', '--engine', 'clash']).status, 0)
})

test('Clash rejects unrelated owners, missing sockets, split and rejected routes', () => {
  for (const scenario of [
    { OWNER: 'Surge' }, { OWNER: 'Clash Verge' }, { UNIT: '9' },
    { SECOND: 'en1' }, { SECOND: 'utun7' }, { FLAGS: 'UP,REJECT' }, { FLAGS: 'BLACKHOLE' },
  ]) {
    assert.match(check(['--engine', 'clash'], scenario).stdout, /policy would be locked/)
  }
})

test('all Clash targets share a TUN-enabled profile with DoH bootstrap and AI DNS protection', t => {
  const out = mkdtempSync(join(tmpdir(), 'clash-profile-'))
  t.after(() => rmSync(out, { recursive: true, force: true }))
  function render(flag) {
    execFileSync(process.execPath, ['scripts/gen-conf.mjs', '--config', 'conf-gen.example.json', flag, '--out', out], { cwd })
    return readFileSync(join(out, 'Clash.yaml'), 'utf8')
  }
  const profile = render('--clash')
  assert.equal(render('--clash-tun'), profile)
  assert.equal(existsSync(join(out, 'Shared.ini')), false)
  assert.equal(existsSync(join(out, 'Surge-Macos.conf')), false)
  assert.equal(render('--all'), profile)
  assert.match(profile, /^tun:\n  enable: true\n  dns-mode: native\n  strict-route: true/m)
  assert.match(profile, /^  auto-route: true$/m)
  assert.match(profile, /^  default-nameserver:\n(?:    #.*\n)*    - https:\/\/1\.1\.1\.1\/dns-query\n    - https:\/\/8\.8\.8\.8\/dns-query\n  nameserver:/m)
  assert.doesNotMatch(profile, /\{\{/)
  assert.match(profile, /^  enhanced-mode: fake-ip$/m)
  assert.match(profile, /^  direct-nameserver-follow-policy: true$/m)
  assert.match(profile, /^  direct-nameserver:\n    - https:\/\/223\.5\.5\.5\/dns-query\n    - https:\/\/223\.6\.6\.6\/dns-query$/m)
  assert.equal(profile.match(/^  nameserver-policy:/gm)?.length, 1)
  assert.equal(profile.match(/"rcode:\/\/refused"/g)?.length, 4)
  assert.equal(profile.match(/^ +url: https:\/\/cp\.cloudflare\.com\/generate_204$/gm)?.length, 3)
  assert.doesNotMatch(profile, /\.\/Rules\/GeolocationCN\.list/)
  const geo = readFileSync(new URL('Rules/GeolocationCN.list', cwd), 'utf8').split('\n')
    .map(line => line.trim()).filter(line => line && !line.startsWith('#'))
  const payload = geo.map(rule => `      - ${JSON.stringify(rule)}`).join('\n')
  assert.ok(profile.includes(`  GeolocationCN:\n    type: inline\n    behavior: classical\n    payload:\n${payload}\n`))
  assert.equal(profile.match(/^  - AND,\(\(NETWORK,UDP\),\(DST-PORT,443\),/gm)?.length, 4)
  for (const [list, group] of [['Anthropic', 'Anthropic 👑'], ['OpenAI', 'OpenAI'], ['Gemini', 'Gemini'], ['AI_Suite', 'AI Suite']]) {
    assert.ok(profile.includes(`    "rule-set:${list}": "rcode://refused"\n`))
    assert.ok(profile.includes(`  ${list}:\n    type: inline\n`))
    assert.ok(profile.includes(`  - name: "${group}"\n`))
    const reject = profile.indexOf(`  - AND,((NETWORK,UDP),(DST-PORT,443),(RULE-SET,${list})),REJECT\n`)
    const route = profile.indexOf(`  - RULE-SET,${list},${group}\n`)
    assert.ok(reject >= 0 && reject < route)
  }
})
