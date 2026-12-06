import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (/node_modules\/(recharts|d3-|victory-vendor)/.test(id)) return 'charts'
          if (/node_modules\/(react|react-dom|react-router|scheduler)\//.test(id)) return 'framework'
        },
      },
    },
  },
})
