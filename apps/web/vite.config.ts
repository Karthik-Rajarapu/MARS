import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The API serves the built app from the same origin (D-18). In development, Vite proxies /api to it.
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': 'http://localhost:8080' } },
  build: { outDir: 'dist', sourcemap: true },
});
