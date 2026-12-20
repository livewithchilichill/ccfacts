import fs from 'node:fs/promises';
import path from 'node:path';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { AnyFactSchema, FACT_SCHEMAS_BY_KIND } from './schema.js';

export function generateJsonSchemas(): Record<string, Record<string, unknown>> {
  const result: Record<string, Record<string, unknown>> = {
    'fact.schema.json': zodToJsonSchema(AnyFactSchema, 'CCFact') as Record<string, unknown>,
  };

  for (const [kind, schema] of Object.entries(FACT_SCHEMAS_BY_KIND)) {
    result[`${kind}.schema.json`] = zodToJsonSchema(schema, `CCFact_${kind}`) as Record<
      string,
      unknown
    >;
  }

  return result;
}

export async function writeJsonSchemas(outDir: string): Promise<void> {
  await fs.mkdir(outDir, { recursive: true });
  const schemas = generateJsonSchemas();
  for (const [filename, content] of Object.entries(schemas)) {
    await fs.writeFile(
      path.join(outDir, filename),
      JSON.stringify(content, null, 2) + '\n',
      'utf8',
    );
  }
}
