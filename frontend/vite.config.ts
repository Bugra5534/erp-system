import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // Laravel arka ucu (php artisan serve) geliştirmede 8000 portunda çalışır.
    // `VITE_USE_MOCK=false` iken /api istekleri buraya yönlendirilir.
    proxy: {
      '/api': {
        target: 'http://localhost:8000',
        changeOrigin: true,
      },
    },
  },
})
