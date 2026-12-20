import fs from 'node:fs/promises';
import path from 'node:path';
import { stringify as stringifyYaml } from 'yaml';
import { z } from 'zod';
import { resolveTargetRelativePath } from './paths.js';
import { AnyFactSchema, FactKind } from './schema.js';
import { validateDataDirectory } from './validator.js';

export const ActorSchema = z.object({
  sub: z.string().min(1),
  name: z.string().min(1),
  role: z.enum(['maintainer', 'volunteer']),
});

export const MutationPayloadSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('upsert'),
    request_id: z.string().optional(),
    fact: AnyFactSchema,
    path_hint: z
      .object({
        group: z.string().optional(),
        region: z.string().optional(),
        city: z.string().optional(),
      })
      .optional(),
    actor: ActorSchema,
    reason: z.string().max(500).optional(),
    mode: z.enum(['direct', 'pr']).optional(),
  }),
  z.object({
    action: z.literal('delete'),
    request_id: z.string().optional(),
    kind: z.enum(['work', 'concert', 'event', 'character', 'glossary']),
    id: z.string().min(1),
    actor: ActorSchema,
    reason: z.string().max(500).optional(),
    mode: z.enum(['direct', 'pr']).optional(),
  }),
]);

export type MutationPayload = z.infer<typeof MutationPayloadSchema>;

export interface ApplyMutationResult {
  action: 'upsert' | 'delete';
  kind: FactKind;
  id: string;
  deliveryMode: 'direct' | 'pr';
  targetRelativePath: string;
  removedRelativePath?: string;
  warnings: string[];
}

export async function applyMutation(
  dataDir: string,
  rawPayload: unknown,
): Promise<ApplyMutationResult> {
  const payload = MutationPayloadSchema.parse(rawPayload);

  // Enforce tiered policy: volunteers can never direct-commit to main
  const deliveryMode: 'direct' | 'pr' =
    payload.actor.role === 'maintainer' && payload.mode === 'direct'
      ? 'direct'
      : 'pr';

  const beforeReport = await validateDataDirectory(dataDir, {
    requireMergeReady: true,
  });
  if (!beforeReport.valid) {
    throw new Error('Existing repository data is invalid; aborting mutation');
  }

  if (payload.action === 'delete') {
    const existing = beforeReport.records.find(
      (r) => r.fact.kind === payload.kind && r.fact.id === payload.id,
    );
    if (!existing) {
      throw new Error(`Fact ${payload.kind}/${payload.id} does not exist`);
    }

    const fullPath = path.join(dataDir, existing.relativePath);
    await fs.unlink(fullPath);

    const afterReport = await validateDataDirectory(dataDir, {
      requireMergeReady: true,
    });
    if (!afterReport.valid) {
      await fs.mkdir(path.dirname(fullPath), { recursive: true });
      await fs.writeFile(
        fullPath,
        stringifyYaml(existing.fact, { lineWidth: 100 }),
        'utf8',
      );
      const msgs = afterReport.errors.map((e) => `${e.file}: ${e.message}`).join('; ');
      throw new Error(`Cannot delete ${payload.kind}/${payload.id}: ${msgs}`);
    }

    return {
      action: 'delete',
      kind: payload.kind,
      id: payload.id,
      deliveryMode,
      targetRelativePath: `data/${existing.relativePath}`,
      warnings: afterReport.warnings.map((w) => `${w.file}: ${w.message}`),
    };
  }

  // Direct commits must be merge-ready; volunteer/PR submissions may carry needs_review/draft
  const requireMergeReadyAfter = deliveryMode === 'direct';

  const fact = {
    ...payload.fact,
    updated_at: payload.fact.updated_at ?? new Date().toISOString().slice(0, 10),
  };

  const existing = beforeReport.records.find(
    (r) => r.fact.kind === fact.kind && r.fact.id === fact.id,
  );

  let targetRelFromData: string;
  if (
    existing &&
    !payload.path_hint?.group &&
    !payload.path_hint?.region &&
    !payload.path_hint?.city
  ) {
    targetRelFromData = existing.relativePath;
  } else {
    targetRelFromData = resolveTargetRelativePath(fact, payload.path_hint ?? {});
  }

  const targetFullPath = path.join(dataDir, targetRelFromData);
  const oldFullPath =
    existing && existing.relativePath !== targetRelFromData
      ? path.join(dataDir, existing.relativePath)
      : undefined;

  const prevTargetContent = existing
    ? await fs.readFile(path.join(dataDir, existing.relativePath), 'utf8')
    : undefined;

  await fs.mkdir(path.dirname(targetFullPath), { recursive: true });
  await fs.writeFile(targetFullPath, stringifyYaml(fact, { lineWidth: 100 }), 'utf8');
  if (oldFullPath) {
    await fs.unlink(oldFullPath);
  }

  const afterReport = await validateDataDirectory(dataDir, {
    requireMergeReady: requireMergeReadyAfter,
  });
  if (!afterReport.valid) {
    if (oldFullPath && prevTargetContent !== undefined) {
      await fs.mkdir(path.dirname(oldFullPath), { recursive: true });
      await fs.writeFile(oldFullPath, prevTargetContent, 'utf8');
      await fs.rm(targetFullPath, { force: true });
    } else if (prevTargetContent !== undefined) {
      await fs.writeFile(targetFullPath, prevTargetContent, 'utf8');
    } else {
      await fs.rm(targetFullPath, { force: true });
    }
    const msgs = afterReport.errors.map((e) => `${e.file}: ${e.message}`).join('; ');
    throw new Error(`Validation failed after upsert: ${msgs}`);
  }

  return {
    action: 'upsert',
    kind: fact.kind,
    id: fact.id,
    deliveryMode,
    targetRelativePath: `data/${targetRelFromData}`,
    removedRelativePath: oldFullPath ? `data/${existing!.relativePath}` : undefined,
    warnings: afterReport.warnings
      .filter((w) => w.file === targetRelFromData)
      .map((w) => w.message),
  };
}
