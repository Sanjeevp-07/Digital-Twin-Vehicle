import { defineConfig } from 'vite';
import path from 'path';

export default defineConfig({
  base: './',
  resolve: {
    alias: {
      '@shared': path.resolve(import.meta.dirname, '../shared')
    }
  },
  server: {
    port: 3001,
    open: true,
    host: true,
    fs: {
      allow: ['..']
    }
  },
  build: {
    outDir: 'dist',
    sourcemap: true
  }
});
