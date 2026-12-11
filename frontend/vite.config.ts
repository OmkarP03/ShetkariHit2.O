import { fileURLToPath, URL } from 'node:url';
import { copyFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

const pagesBase = process.env.SHK_PAGES_BASE || '/';

export default defineConfig({
  base: pagesBase,
  plugins: [
    react(),
    ...(pagesBase === '/' ? [] : [{
      name: 'github-pages-routes',
      apply: 'build' as const,
      closeBundle() {
        const output = fileURLToPath(new URL('./dist', import.meta.url));
        const shell = resolve(output, 'index.html');
        copyFileSync(shell, resolve(output, '404.html'));
        for (const route of ['today', 'reset-password', 'advisor', 'login', 'prices', 'market', 'market/charts',
          'market/compare', 'marketplace', 'marketplace/desk', 'weather', 'schemes', 'account', 'field', 'ask',
          'signup', 'forgot-password', 'welcome', 'setup/farm', 'setup/plot', 'advisory', 'crop']) {
          const folder = resolve(output, route);
          mkdirSync(folder, { recursive: true });
          copyFileSync(shell, resolve(folder, 'index.html'));
        }
      },
    }]),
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
        start_url: pagesBase,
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
