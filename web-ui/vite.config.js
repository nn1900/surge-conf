import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const editorPort = Number(process.env.PORT ?? 4173)
const devPort = Number(process.env.VITE_PORT ?? 5174)
const target = `http://127.0.0.1:${editorPort}`

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: devPort,
    strictPort: true,
    fs: {
      strict: true,
      allow: [fileURLToPath(new URL('.', import.meta.url)), fileURLToPath(new URL('../lib/host-pins.mjs', import.meta.url))],
      deny: ['.env', '.env.*', '*.{crt,pem,key,p12,pfx,cer,der}', '.npmrc', '.yarnrc.yml', '**/.git/**',
        'conf-gen.json', '**/.backups/**', '**/.conf/**', 'Clash.yaml', 'Shared.ini', 'Surge-*.conf'],
    },
    proxy: {
      '/api/': {
        target,
        changeOrigin: true,
        configure(proxy) {
          proxy.on('proxyReq', (outgoing, request) => {
            // The backend still rejects any Origin other than its own. Map only
            // the exact local development origin; never rewrite foreign ones.
            if (request.headers.origin === `http://127.0.0.1:${devPort}`) outgoing.setHeader('Origin', target)
          })
        },
      },
    },
  },
})
