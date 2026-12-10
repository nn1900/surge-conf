import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { isObject, validateConfig } from './public/config.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const root = dirname(here)
const limit = 1024 * 1024
const files = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/app.mjs', ['app.mjs', 'text/javascript; charset=utf-8']],
  ['/config.mjs', ['config.mjs', 'text/javascript; charset=utf-8']],
  ['/i18n.mjs', ['i18n.mjs', 'text/javascript; charset=utf-8']],
])
const revisionOf = contents => createHash('sha256').update(contents).digest('hex')
const exec = promisify(execFile)
const profileFlags = { macos: '--macos', ios: '--ios', clash: '--clash' }

class RequestError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function readCurrent(path) {
  try {
    const info = lstatSync(path)
    if (!info.isFile()) throw new RequestError(422, 'The configuration path must be a regular file.')
    if (info.size > limit) throw new RequestError(413, 'The configuration file exceeds 1 MB.')
    return readFileSync(path)
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

function parseJSON(text, message) {
  try { return JSON.parse(text) } catch { throw new RequestError(422, message) }
}

async function readBody(req) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw new RequestError(415, 'Use application/json for configuration updates.')
  }
  if (Number(req.headers['content-length']) > limit) throw new RequestError(413, 'The update exceeds 1 MB.')
  const chunks = []
  let length = 0
  // Drain oversized requests without accumulating more data.
  for await (const chunk of req) {
    length += chunk.length
    if (length <= limit) chunks.push(chunk)
  }
  if (length > limit) throw new RequestError(413, 'The update exceeds 1 MB.')
  return parseJSON(Buffer.concat(chunks).toString('utf8'), 'The update is not valid JSON.')
}

function backupConfig(path, contents) {
  const directory = join(dirname(path), '.backups')
  const stamp = new Date().toISOString().replaceAll(':', '-')
  try {
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    if (!lstatSync(directory).isDirectory()) throw new Error('Not a directory')
    replaceFile(join(directory, `conf-gen-${stamp}-${randomUUID()}.json`), contents)
  } catch {
    throw new RequestError(500, 'Could not back up conf-gen.json to .backups. The configuration was not changed.')
  }
}

function replaceFile(path, text) {
  const temp = join(dirname(path), `.${basename(path)}.${randomUUID()}.tmp`)
  try {
    writeFileSync(temp, text, { flag: 'wx', mode: 0o600, flush: true })
    renameSync(temp, path)
  } finally {
    try { unlinkSync(temp) } catch (error) { if (error.code !== 'ENOENT') throw error }
  }
}

async function generateProfiles(configPath, config, profiles, sync) {
  const outDir = resolve(root, config.outDir ?? '.conf')
  const flags = profiles.map(profile => profileFlags[profile])
  const options = { cwd: root, timeout: 120_000, maxBuffer: 256 * 1024 }
  try {
    await exec(process.execPath, ['scripts/gen-conf.mjs', '--config', relative(root, configPath), '--out', outDir, ...flags], options)
  } catch {
    // Generator output can contain credentials from invalid entries. Do not return it to the browser.
    throw new RequestError(422, `Generation failed. Check the profile settings or run npm run gen -- ${flags.join(' ')} in the terminal for details.`)
  }
  if (sync) {
    const ios = profiles.includes('ios')
    const macos = profiles.includes('macos')
    const syncFlags = macos && ios ? ['--with-macos'] : [macos ? '--macos-only' : '--no-macos', '--keep-other-profile']
    try {
      await exec('bash', ['scripts/sync-icloud.sh', ...syncFlags], { ...options, env: { ...process.env, SURGE_CONF_DIR: outDir } })
    } catch (error) {
      const reason = error.stderr?.includes('Surge iCloud folder not found')
        ? 'Turn on iCloud Drive profile sync in Surge and try again.'
        : 'Check the Surge iCloud folder and try again.'
      throw new RequestError(502, `Profiles were generated locally, but iCloud sync failed. ${reason}`)
    }
  }
  return { profiles, synced: sync }
}

export function createConfigServer({ configPath = join(root, 'conf-gen.json') } = {}) {
  let generating = false
  return createServer({ requestTimeout: 15_000 }, async (req, res) => {
    const send = (status, type, body) => {
      res.writeHead(status, {
        'Content-Type': type,
        'Cache-Control': 'no-store',
        'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
      })
      res.end(body)
    }
    const json = (status, data) => send(status, 'application/json; charset=utf-8', JSON.stringify(data))
    try {
      // Disallow arbitrary Host headers (including DNS rebinding) and cross-origin API calls.
      const host = `127.0.0.1:${req.socket.localPort}`
      if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== `http://${host}`)) {
        throw new RequestError(403, 'Open the editor from its local address.')
      }
      if ((req.url === '/api/config' || req.url === '/api/generate') && req.headers['x-surge-config'] !== '1') {
        throw new RequestError(403, 'Open the configuration editor to use this action.')
      }
      if (req.url === '/api/config') {
        if (req.method === 'GET') {
          const text = readCurrent(configPath)
          if (text === null) {
            const { forbid, forbidAllow } = JSON.parse(readFileSync(join(root, 'conf-gen.example.json'), 'utf8'))
            return json(200, { config: { vps: [], subscriptions: [], forbid, forbidAllow }, revision: null })
          }
          const config = parseJSON(text, 'The file is not valid JSON. Repair it in a text editor, then retry.')
          if (!isObject(config)) throw new RequestError(422, 'The file must contain a JSON object. Repair it in a text editor, then retry.')
          return json(200, { config, revision: revisionOf(text) })
        }
        if (req.method === 'PUT') {
          const body = await readBody(req)
          if (generating) throw new RequestError(409, 'Wait for profile generation to finish before saving.')
          const error = validateConfig(body?.config)
          if (error) throw new RequestError(422, error)
          const current = readCurrent(configPath)
          if (body.revision !== (current === null ? null : revisionOf(current))) {
            throw new RequestError(409, 'The file changed on disk. Keep a copy of your edits, then reload before saving again.')
          }
          const text = `${JSON.stringify(body.config, null, 2)}\n`
          if (Buffer.byteLength(text) > limit) throw new RequestError(413, 'The formatted configuration exceeds 1 MB.')
          if (current !== null) backupConfig(configPath, current)
          const latest = readCurrent(configPath)
          if (body.revision !== (latest === null ? null : revisionOf(latest))) {
            throw new RequestError(409, 'The file changed on disk during the save. Reload it before trying again.')
          }
          replaceFile(configPath, text)
          return json(200, { revision: revisionOf(text) })
        }
        res.setHeader('Allow', 'GET, PUT')
        throw new RequestError(405, 'Method not allowed.')
      }
      if (req.url === '/api/generate') {
        if (req.method !== 'POST') {
          res.setHeader('Allow', 'POST')
          throw new RequestError(405, 'Method not allowed.')
        }
        const { profiles, sync, revision } = (await readBody(req)) ?? {}
        if (!Array.isArray(profiles) || profiles.length === 0 || profiles.length > 3 ||
            new Set(profiles).size !== profiles.length || profiles.some(profile => typeof profile !== 'string' || !Object.hasOwn(profileFlags, profile))) {
          throw new RequestError(422, 'Select at least one valid profile to generate.')
        }
        if (typeof sync !== 'boolean' || (sync && !profiles.some(profile => profile !== 'clash'))) {
          throw new RequestError(422, 'iCloud sync requires at least one Surge profile.')
        }
        if (generating) throw new RequestError(409, 'Profile generation is already running.')
        const current = readCurrent(configPath)
        if (current === null) throw new RequestError(409, 'Save the configuration before generating profiles.')
        if (revision !== revisionOf(current)) throw new RequestError(409, 'The file changed on disk. Reload it before generating profiles.')
        const config = parseJSON(current, 'The saved configuration is not valid JSON.')
        const problem = validateConfig(config)
        if (problem) throw new RequestError(422, problem)
        generating = true
        try {
          return json(200, await generateProfiles(configPath, config, profiles, sync))
        } finally {
          generating = false
        }
      }
      if (req.method === 'GET' && files.has(req.url)) {
        const [name, type] = files.get(req.url)
        return send(200, type, readFileSync(join(here, 'public', name)))
      }
      throw new RequestError(404, 'Not found.')
    } catch (error) {
      return json(error.status ?? 500, { error: error.status ? error.message : 'Could not read or save the file. Check the local file permissions.' })
    }
  })
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const port = Number(process.env.PORT ?? '4173')
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('PORT must be an integer from 0 to 65535.')
  const server = createConfigServer()
  server.listen(port, '127.0.0.1', () => console.log(`Configuration editor: http://127.0.0.1:${server.address().port}`))
}
