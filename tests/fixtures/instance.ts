import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * The example deployment described by `instance.config.json`. The tests read
 * it through here; `pnpm build:editor` and `pnpm dev:editor` pass the file
 * itself as `--config`, so the project can build the editor of an instance it
 * is not.
 */
export const INSTANCE_FIXTURE_PATH = fileURLToPath(new URL('./instance.config.json', import.meta.url));
export const INSTANCE_FIXTURE: Readonly<Record<string, unknown>> = JSON.parse(fs.readFileSync(INSTANCE_FIXTURE_PATH, 'utf8'));
