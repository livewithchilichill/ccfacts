import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * True when `moduleUrl` is the script Node was asked to run (`tsx site/build.ts`,
 * `tsx site/publish.ts`). Imported by the tests, the same modules stay silent.
 */
export function isScriptEntryPoint(moduleUrl: string): boolean {
  const invoked = process.argv[1];
  if (invoked === undefined) return false;
  const invokedUrl = pathToFileURL(path.resolve(invoked)).href;
  return process.platform === 'win32' ? invokedUrl.toLowerCase() === moduleUrl.toLowerCase() : invokedUrl === moduleUrl;
}
