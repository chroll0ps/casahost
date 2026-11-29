import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: './',
  root: path.resolve(import.meta.dirname, 'src/renderer'),
  envDir: import.meta.dirname,
  build: {
    outDir: path.resolve(import.meta.dirname, '.vite/renderer/main_window'),
  },
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@renderer': path.resolve(import.meta.dirname, 'src/renderer'),
    },
  },
});
