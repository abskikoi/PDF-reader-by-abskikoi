import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const BASE_PATH = '/PDF-reader-by-abskikoi/';
const ENTRA_LOGIN_ORIGIN = 'https://login.microsoftonline.com';

const PRODUCTION_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self' blob: mediastream:",
  `connect-src 'self' blob: data: ${ENTRA_LOGIN_ORIGIN}`,
  `frame-src 'self' ${ENTRA_LOGIN_ORIGIN}`,
  "object-src 'none'",
  "base-uri 'self'",
  `form-action 'self' ${ENTRA_LOGIN_ORIGIN}`,
].join('; ');

export default defineConfig(() => {
  return {
    base: BASE_PATH,
    plugins: [
      react(),
      tailwindcss(),
      // Inject strict Content Security Policy into built HTML (scoped strictly to Microsoft Entra ID login)
      {
        name: 'inject-production-csp',
        apply: 'build',
        transformIndexHtml(html: string): string {
          const metaTag = `    <meta http-equiv="Content-Security-Policy" content="${PRODUCTION_CSP}" />\n`;
          return html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n${metaTag}`);
        },
      },
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'assets/aistudio/pdf_cffb1117.png',
          'icon.svg',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
        ],
        manifest: {
          id: BASE_PATH,
          name: 'PDF reader/editor',
          short_name: 'PDF Editor',
          description:
            'Upload, view, sign, split, merge, scan documents, attach PDFs, and share to any app.',
          theme_color: '#DC2626',
          background_color: '#F4F6F9',
          display: 'standalone',
          orientation: 'any',
          start_url: BASE_PATH,
          scope: BASE_PATH,
          icons: [
            {
              src: `${BASE_PATH}assets/aistudio/pdf_cffb1117.png`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: `${BASE_PATH}pwa-192x192.png`,
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: `${BASE_PATH}pwa-512x512.png`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: `${BASE_PATH}pwa-maskable-512x512.png`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2,mjs}'],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          navigateFallback: `${BASE_PATH}index.html`,
          navigateFallbackDenylist: [
            /^\/\.auth\//,
            /^\/PDF-reader-by-abskikoi\/\.auth\//,
            /[?&](code|state|error|error_description|id_token|access_token|session_state|client_info)=/i,
            /\/auth-callback/i,
          ],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/login\.microsoftonline\.com\//i,
              handler: 'NetworkOnly',
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
        },
      },
    ],
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
