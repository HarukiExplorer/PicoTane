import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { devApi } from './server/dev.ts'

export default defineConfig(({ mode }) => ({
  cacheDir: 'node_modules/.vite-' + mode,
  plugins: [
    react(),
    {
      name: 'picotane-api',
      async configureServer(server) {
        server.middlewares.use(await devApi(mode))
      },
      async configurePreviewServer(server) {
        server.middlewares.use(await devApi(mode))
      },
    },
  ],
  server: {
    host: '127.0.0.1',
    cors: false,
    fs: {
      deny: [
        '.env',
        '.env.*',
        '*.{crt,pem}',
        '**/.git/**',
        '**/.local/**',
        '**/.tmp/**',
        '**/.dev.vars*',
        '**/PicoTane-Games/**',
        '**/test-results/**',
      ],
    },
    watch: { ignored: ['**/.local/**', '**/.tmp/**', '**/PicoTane-Games/**', '**/test-results/**'] },
  },
  preview: { host: '127.0.0.1', cors: false },
  build: { target: 'es2022', assetsInlineLimit: 0 },
}))
