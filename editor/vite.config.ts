import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, searchForWorkspaceRoot } from 'vite';
import react from '@vitejs/plugin-react';
import { editorOutputDir } from '../src/instance.js';
import { loadInstanceConfig } from '../src/instance-config.js';

/**
 * The Infobox editor is a separate Vite app that shares the content schema,
 * path rules and Infobox spec with the static API build by importing them
 * straight from `../src` (single source of truth, no schema duplication).
 *
 * It is built once per instance. The instance's configuration (the data origin
 * the editor fetches, the repository it opens Pull Requests against, the
 * dashboard allowed to drive it, the path it is served under) is injected at
 * build time as the constant `__CCFACTS_INSTANCE__`, read by `getInstance()`
 * in `src/instance.ts`. It comes from `CCFACTS_INSTANCE`: a path to the
 * instance's `ccfacts.config.json`, or the configuration's own JSON. The
 * `ccfacts build editor` and `ccfacts dev editor` commands set it.
 *
 * The build goes to `dist/editor` of the directory the command runs in (the
 * static API build preserves it when it empties `dist/`). The editor's sources
 * live in this package, which may be installed anywhere, so the development
 * server is told explicitly which directories it may serve.
 */
const EDITOR_DIR = fileURLToPath(new URL('.', import.meta.url));
const PACKAGE_DIR = path.dirname(EDITOR_DIR);
const instance = loadInstanceConfig(process.env.CCFACTS_INSTANCE);

/** The editor reads the published dataset of its instance, not the dev server's. */
const apiProxy = { '/v1': { target: instance.dataOrigin, changeOrigin: true } };

export default defineConfig({
  root: EDITOR_DIR,
  // The dependency pre-bundle goes to the instance, not into this package's directory
  cacheDir: path.resolve('node_modules/.vite/ccfacts-editor'),
  base: instance.editorBasePath,
  plugins: [react()],
  define: {
    __CCFACTS_INSTANCE__: JSON.stringify(instance),
  },
  build: {
    outDir: path.resolve('dist', editorOutputDir(instance)),
    // outDir sits outside `root`, so Vite only empties it when told to
    emptyOutDir: true,
    sourcemap: false,
    target: 'es2022',
  },
  server: {
    port: 5173,
    proxy: apiProxy,
    fs: {
      allow: [PACKAGE_DIR, searchForWorkspaceRoot(process.cwd())],
    },
  },
  preview: {
    port: 4173,
    proxy: apiProxy,
  },
});
