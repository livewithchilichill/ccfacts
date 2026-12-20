/**
 * What an instance consumes from CCFacts as a library, besides the `ccfacts`
 * command line: the content contract, the validation and build functions, and
 * the instance configuration contract.
 *
 * This entry pulls in Node.js APIs. The editor must keep importing the
 * individual modules (`./instance.js`, `./schema.js`, …) instead: it runs in
 * the browser.
 */

export * from './apply-mutation.js';
export * from './build-api.js';
export * from './infobox-spec.js';
export * from './instance.js';
export * from './instance-config.js';
export * from './paths.js';
export * from './schema.js';
export * from './schemas-export.js';
export * from './validator.js';
