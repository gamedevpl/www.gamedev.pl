import { z } from 'zod';
import { normalizeManagedState, type ManagedSession } from './managed-agent.js';

export const ANTHROPIC_VENDOR = 'anthropic';

const UsageSchema = z
  .object({
    input_tokens: z.number().nonnegative().optional(),
    output_tokens: z.number().nonnegative().optional(),
    cache_read_input_tokens: z.number().nonnegative().optional(),
    cache_creation_input_tokens: z.number().nonnegative().optional(),
    // Sessions split writes by lifetime; messages report the flat sum.
    cache_creation: z
      .object({
        ephemeral_5m_input_tokens: z.number().nonnegative().optional(),
        ephemeral_1h_input_tokens: z.number().nonnegative().optional(),
      })
      .nullish()
      .catch(undefined),
    // Whole cents as a string, at public list rates.
    list_cost: z
      .object({ amount: z.string().regex(/^\d+$/), currency: z.literal('USD') })
      .nullish()
      .catch(undefined),
  })
  .partial();

export const SessionSchema = z.object({
  id: z.string().min(1),
  status: z.string().optional(),
  model: z.string().optional(),
  agent: z
    .object({ model: z.object({ id: z.string().min(1) }) })
    .nullish()
    .catch(undefined),
  created_at: z.string().optional(),
  ended_at: z.string().optional(),
  stop_reason: z.object({ type: z.string().optional() }).optional(),
  usage: UsageSchema.optional(),
});

function cacheWrites(usage: z.infer<typeof UsageSchema> | undefined): number {
  const split = usage?.cache_creation;
  if (!split) return usage?.cache_creation_input_tokens ?? 0;
  return (split.ephemeral_5m_input_tokens ?? 0) + (split.ephemeral_1h_input_tokens ?? 0);
}

export function toSession(parsed: z.infer<typeof SessionSchema>): ManagedSession {
  const usage = parsed.usage; // Cache reads are input tokens too.
  const cacheReadTokens = usage?.cache_read_input_tokens ?? 0;
  const cacheWriteTokens = cacheWrites(usage);
  const inputTokens = (usage?.input_tokens ?? 0) + cacheReadTokens + cacheWriteTokens;
  const model = parsed.agent?.model.id ?? parsed.model;
  const outputTokens = usage?.output_tokens ?? 0;
  const hasUsage = usage !== undefined;
  return {
    id: parsed.id,
    state: normalizeManagedState(parsed.status),
    ...(parsed.status ? { vendorState: parsed.status } : {}),
    ...(hasUsage
      ? {
          usage: {
            unit: 'tokens' as const,
            vendor: ANTHROPIC_VENDOR,
            inputTokens,
            outputTokens,
            cacheReadTokens,
            cacheWriteTokens,
            ...(usage.list_cost ? { listCostUsd: Number(usage.list_cost.amount) / 100 } : {}),
            ...(model ? { model } : {}),
          },
        }
      : {}),
    ...(parsed.created_at ? { startedAt: parsed.created_at } : {}),
    ...(parsed.ended_at ? { endedAt: parsed.ended_at } : {}),
    ...(parsed.stop_reason?.type ? { stopReason: parsed.stop_reason.type } : {}),
  };
}
