import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  // The artifact build is served from a sub-path, so its file links must be relative.
  base: mode === 'artifact' ? './' : '/',
  build: {
    outDir: mode === 'artifact' ? 'dist-artifact' : 'dist',
  },
  server: {
    port: 5173,
    // In development the API runs separately; forward /api calls to it.
    proxy: {
      '/api': 'http://localhost:3001',
      '/socket.io': { target: 'http://localhost:3001', ws: true },
    },
  },
}));
