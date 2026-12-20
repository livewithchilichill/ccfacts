#!/usr/bin/env node
// The command line is TypeScript. Registering tsx here covers every module the
// dynamic import below pulls in; it resolves from this package, never from the
// instance the command runs in.
import 'tsx/esm';

await import('../src/cli.ts');
