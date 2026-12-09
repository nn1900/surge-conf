import { lookup } from 'node:dns/promises'

export const ANTHROPIC_NAMES = [
  'claude.ai',
  'api.anthropic.com',
  'anthropic.com',
  'claude.com',
]

export function addressKind(ip) {
  if (/^198\.(1[89])\.\d+\.\d+$/.test(ip)) return 'fake-ip'
  if (
    /^(127\.|10\.|192\.168\.|169\.254\.)/.test(ip) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(ip) ||
    ip === '::1'
  ) {
    return 'private'
  }
  return 'public'
}

export async function resolveName(name) {
  const started = Date.now()
  try {
    const rows = await lookup(name, { all: true, verbatim: true })
    const answers = rows.map((row) => row.address)
    const kinds = answers.map(addressKind)
    return {
      name,
      answers,
      kinds,
      leak: kinds.includes('public'),
      ms: Date.now() - started,
    }
  } catch (err) {
    return {
      name,
      answers: [],
      kinds: [],
      leak: false,
      error: err.code || err.message,
      ms: Date.now() - started,
    }
  }
}

export function dnsVerdict(rows) {
  const leaked = rows.filter((row) => row.leak)
  const answered = rows.filter((row) => !row.error)
  const captured = answered.filter((row) => row.kinds.includes('fake-ip'))

  if (leaked.length) {
    return {
      leak: true,
      summary: `${leaked.map((row) => row.name).join(', ')} resolved to a public address on this machine. That name left the Anthropic proxy path.`,
    }
  }
  if (answered.length && captured.length === answered.length) {
    return {
      leak: false,
      summary:
        'These Anthropic names resolved to a Surge fake address. No upstream resolver was asked. The real lookup happens on the Anthropic proxy when the connection opens.',
    }
  }
  return {
    leak: false,
    summary:
      'No public answer came back for the Anthropic names. A resolver seen on some other hostname is not evidence of a Claude DNS leak.',
  }
}
