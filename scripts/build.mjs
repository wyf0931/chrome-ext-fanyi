import { build } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const distDir = resolve(rootDir, 'dist');
const isWatch = process.argv.includes('--watch');

async function buildExtension() {
  if (!isWatch && existsSync(distDir)) {
    rmSync(distDir, { recursive: true, force: true });
  }
  mkdirSync(distDir, { recursive: true });

  // Copy static assets (manifest.json, icons)
  cpSync(resolve(rootDir, 'public'), distDir, { recursive: true });

  // Pass 1: Extension pages (popup, sidepanel) + MV3 Service Worker (ES modules)
  await build({
    configFile: false,
    root: rootDir,
    base: './',
    plugins: [react(), tailwindcss()],
    build: {
      outDir: distDir,
      emptyOutDir: false,
      sourcemap: false,
      minify: 'esbuild',
      watch: isWatch ? {} : null,
      rollupOptions: {
        input: {
          popup: resolve(rootDir, 'popup.html'),
          sidepanel: resolve(rootDir, 'sidepanel.html'),
          offscreen: resolve(rootDir, 'offscreen.html'),
          background: resolve(rootDir, 'src/background/index.ts'),
        },
        output: {
          entryFileNames: (chunkInfo) => {
            if (chunkInfo.name === 'background') return 'background.js';
            return 'assets/[name]-[hash].js';
          },
          chunkFileNames: 'assets/[name]-[hash].js',
          assetFileNames: 'assets/[name]-[hash][extname]',
        },
      },
    },
  });

  // Pass 2: Content Script as a 100% self-contained IIFE bundle (with inline Shadow DOM CSS)
  await build({
    configFile: false,
    root: rootDir,
    base: './',
    plugins: [react(), tailwindcss()],
    define: {
      'process.env.NODE_ENV': JSON.stringify('production'),
    },
    build: {
      outDir: distDir,
      emptyOutDir: false,
      sourcemap: false,
      minify: 'esbuild',
      watch: isWatch ? {} : null,
      lib: {
        entry: resolve(rootDir, 'src/content/index.tsx'),
        name: 'GlossContent',
        formats: ['iife'],
        fileName: () => 'content.js',
      },
      rollupOptions: {
        output: {
          inlineDynamicImports: true,
        },
      },
    },
  });

  console.log('\n✓ Gloss MV3 bundle built successfully -> dist/');
}

buildExtension().catch((err) => {
  console.error('Build failed:', err);
  process.exit(1);
});
