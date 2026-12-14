import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { defineConfig } from 'electron-vite';
import type { Plugin } from 'vite';

const MESHOPT_DECODER_FILE = 'vendor/meshopt_decoder.js';

const readMeshoptDecoder = () =>
  readFileSync(createRequire(import.meta.url).resolve('meshoptimizer/decoder.cjs'));

const meshoptDecoderPlugin = (): Plugin => ({
  name: 'character-room:meshopt-decoder',
  generateBundle() {
    this.emitFile({
      type: 'asset',
      fileName: MESHOPT_DECODER_FILE,
      source: readMeshoptDecoder(),
    });
  },
  configureServer(server) {
    server.middlewares.use(`/${MESHOPT_DECODER_FILE}`, (_req, res) => {
      res.setHeader('Content-Type', 'text/javascript');
      res.end(readMeshoptDecoder());
    });
  },
});

export default defineConfig({
  main: {
    build: {
      rolldownOptions: {
        input: { main: resolve('src/main/app/main.ts') },
      },
    },
  },
  preload: {
    build: {
      externalizeDeps: false,
      rolldownOptions: {
        input: { index: resolve('src/preload/index.ts') },
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  renderer: {
    plugins: [meshoptDecoderPlugin()],
    build: {
      sourcemap: true,
      rolldownOptions: {
        input: resolve('src/renderer/index.html'),
      },
    },
  },
});
