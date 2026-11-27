import { defineConfig } from 'vite';

// `base: './'` keeps asset URLs relative, which the Electron build will need later.
export default defineConfig({
  base: './',
  server: {
    port: 5173,
    open: true,
    proxy: {
      '/api': 'http://localhost:3001',
    },
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
  },
});
