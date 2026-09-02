import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    tailwindcss(),
    react()
  ],
  optimizeDeps: {
    include: ['react-simple-maps', 'prop-types']
  },
  server: {
    proxy: {
      '/regions': {
        target: 'http://localhost:3000',
        changeOrigin: true
      },
      '/countries': {
        target: 'http://localhost:3000',
        changeOrigin: true
      },
      '/series': {
        target: 'http://localhost:3000',
        changeOrigin: true
      }
    }
  }
})
