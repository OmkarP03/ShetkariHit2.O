import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.png'],
      manifest: {
        name: 'ShetkariHit',
        short_name: 'ShetkariHit',
        description: 'Cotton price forecasts and farmer scheme matching',
        theme_color: '#0E2A20',
        background_color: '#F6F6EF',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html}', 'hero.jpg', 'models/cotton/*.{csv,json}'],
        globIgnores: ['**/legacy-cache-cleanup.js'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        importScripts: ['legacy-cache-cleanup.js'],
      }
    })
  ],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: { host: true, port: 5173 }
});
