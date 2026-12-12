/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Dev: the game server (npm run dev:server) listens on 8080; Socket.IO is proxied so the
  // client always talks to its own origin, as in production.
  server: {
    proxy: { '/socket.io': { target: 'http://localhost:8080', ws: true } },
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1500,
  },
  test: {
    environment: 'node',
    pool: 'forks',
    include: ['src/tests/**/*.test.ts'],
  },
});
