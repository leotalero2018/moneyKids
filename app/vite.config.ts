import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['apple-touch-icon.png'],
      manifest: {
        name: 'Money Kids',
        short_name: 'Money Kids',
        description: 'Facturas de verdad para niños',
        lang: 'es',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#fff0f6',
        theme_color: '#b45cf2',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // the app shell only: Firestore and Storage do their own caching, and
        // a service worker caching authenticated API responses is how you
        // serve one family's data to another
        // plus the pig's voice clips and their manifest, so it talks offline.
        // Only voice/manifest.json among the JSON files; .hashes.json is dev-only.
        globPatterns: ['**/*.{js,css,html,png,svg,woff2,mp3,wav}', 'voice/manifest.json'],
        // push-sw.js is loaded by the worker itself, not cached as a page asset
        globIgnores: ['**/.hashes.json', 'push-sw.js'],
        importScripts: ['push-sw.js'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/__/],
      },
      devOptions: { enabled: false },
    }),
  ],
  server: { port: 5173 },
});
