import { defineConfig } from 'vite';

const CHUNK_LIMIT_WITH_INLINED_RAPIER_WASM_KB = 3200;

export default defineConfig({
  base: './',
  server: { port: 5173 },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: CHUNK_LIMIT_WITH_INLINED_RAPIER_WASM_KB,
  },
});
