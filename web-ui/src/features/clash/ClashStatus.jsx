import { useEffect, useRef, useState } from 'react'
import { Icon, useLanguage } from '../../shared/ui.jsx'

export function ClashStatus({ status, onError }) {
  const { t } = useLanguage()
  const [copiedUrl, setCopiedUrl] = useState(null)
  const timer = useRef(null)
  const link = useRef(null)
  const url = status?.running ? status.lanUrl : null
  const copied = url !== null && copiedUrl === url
  useEffect(() => () => clearTimeout(timer.current), [])
  const state = status === undefined ? 'Checking status…' : status === null ? 'Status unavailable' : status.running ? 'Running' : 'Not running'
  async function copy() {
    clearTimeout(timer.current)
    try {
      await navigator.clipboard.writeText(url)
      setCopiedUrl(url)
      timer.current = setTimeout(() => setCopiedUrl(null), 2000)
    } catch {
      setCopiedUrl(null)
      if (link.current) {
        const range = document.createRange()
        range.selectNodeContents(link.current)
        const selection = window.getSelection()
        selection?.removeAllRanges()
        selection?.addRange(range)
      }
      onError('Could not copy automatically. The URL is selected so you can copy it manually.')
    }
  }
  return <div className="clash-service">
    <div className="clash-status" role="status"><span className="clash-dot" data-running={status?.running === true} aria-hidden="true" />
      <strong>{t('Clash server')}</strong><span id="clash-state">{t(state)}</span></div>
    {url ? <div id="clash-lan-address"><a id="clash-lan-link" ref={link} href={url} target="_blank" rel="noopener noreferrer">{url}</a>
      <button id="copy-clash-url" className="plain icon-only" type="button" data-copied={copied} aria-label={t('Copy Clash URL')}
        title={t(copied ? 'Clash URL copied.' : 'Copy Clash URL')} onClick={copy}><Icon name={copied ? 'check' : 'copy'} /></button>
      <span className="visually-hidden" role="status">{copied && t('Clash URL copied.')}</span>
    </div> : status?.running && <span id="clash-no-lan">{t('No LAN address')}</span>}
  </div>
}
