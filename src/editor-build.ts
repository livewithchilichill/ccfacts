import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Builds and serves the Infobox editor through Vite's JavaScript API, from the
 * editor's own configuration file. The editor is one Vite app shared by every
 * instance: which data origin, repository and dashboard it is built for comes
 * from the instance configuration that `editor/vite.config.ts` reads from
 * `CCFACTS_INSTANCE`, so the command line only has to say where the output goes.
 *
 * Vite is loaded lazily: validating data or applying a mutation never needs it.
 */

/** The editor's sources and its Vite configuration. */
export const EDITOR_DIR = fileURLToPath(new URL('../editor/', import.meta.url));
const EDITOR_CONFIG_FILE = path.join(EDITOR_DIR, 'vite.config.ts');

/** Writes the editor build to `outDir` (emptied first). */
export async function buildEditor(outDir: string): Promise<void> {
  const { build } = await import('vite');
  await build({ configFile: EDITOR_CONFIG_FILE, build: { outDir } });
}

export interface ServeEditorOptions {
  /** Port of the development server; Vite picks the next free one when taken. */
  port?: number;
  /** Host to listen on. */
  host?: string;
}

/** Starts the editor's development server and resolves when it is listening. */
export async function serveEditor(options: ServeEditorOptions = {}): Promise<void> {
  const { createServer } = await import('vite');
  const server = await createServer({
    configFile: EDITOR_CONFIG_FILE,
    server: { port: options.port, host: options.host },
  });
  await server.listen();
  server.printUrls();
}
