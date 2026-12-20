import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  plugins: [
    preact(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: null,
      includeAssets: ['icon-192.png', 'icon-512.png', 'favicon.svg'],
      workbox: {
        globPatterns: ['**/*.{js,css,html,woff2,png,svg}'],
        navigateFallback: 'index.html',
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        importScripts: ['sw-notify.js'],
      },
      manifest: {
        name: 'مقعد — إدارة مساحات العمل والدراسة',
        short_name: 'مقعد',
        description: 'نظام إدارة مساحات العمل والدراسة: جلسات، كافيتريا، اشتراكات، قاعات، لوكرز، تقارير. يعمل بدون إنترنت.',
        lang: 'ar', dir: 'rtl', start_url: './', scope: './', display: 'standalone',
        background_color: '#f4f1ea', theme_color: '#1d4a37',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  // يُبنى الموقع مباشرة في مجلد docs الذي تنشره GitHub Pages
  build: { target: 'es2019', chunkSizeWarningLimit: 1500, outDir: process.env.VITE_DEMO_ONLY ? 'dist-demo' : '../docs', emptyOutDir: true },
});
