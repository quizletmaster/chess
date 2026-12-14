import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  // The artifact and GitHub Pages builds are served from a sub-path, so file links must be relative.
  base: mode === 'artifact' || mode === 'pages' ? './' : '/',
  build: {
    // The Pages build goes to play/ at the repo root, which GitHub Pages serves.
    outDir: mode === 'artifact' ? 'dist-artifact' : mode === 'pages' ? '../play' : 'dist',
    emptyOutDir: true,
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
