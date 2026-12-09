import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { reportApi } from './server/plugin.mjs'

export default defineConfig({
  plugins: [react(), reportApi()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
  preview: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
})
