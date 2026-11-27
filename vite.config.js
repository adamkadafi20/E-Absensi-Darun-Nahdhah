import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: true,
        // Prefix /api harus sampai ke Express; rewrite identik hanya menegaskan hal ini.
        rewrite: (path) => path,
        credentials: true,
      },
    },
  },
})
