import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' lets Electron load dist/index.html straight from disk.
export default defineConfig({
  base: './',
  plugins: [react()],
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  build: { outDir: 'dist', emptyOutDir: true },
});
