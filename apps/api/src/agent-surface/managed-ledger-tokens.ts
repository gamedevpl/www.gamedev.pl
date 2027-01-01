import type { AgentSessionTokens } from '../creation/job-state.js';
import type { ManagedGeminiTokenUsage, ManagedOpenAiTokenUsage, ManagedTokenUsage } from './managed-agent.js';

// Discriminated by shape: a flat usage's vendor field is just string.
export function ledgerTokens(
  usage: ManagedTokenUsage | ManagedGeminiTokenUsage | ManagedOpenAiTokenUsage,
): AgentSessionTokens {
  if ('toolUseTokens' in usage) {
    return {
      vendor: 'gemini',
      model: usage.model,
      input: usage.inputTokens,
      output: usage.outputTokens,
      total: usage.totalTokens,
      thought: usage.thoughtTokens,
      cached: usage.cachedTokens,
      toolUse: usage.toolUseTokens,
    };
  }
  if ('reasoningTokens' in usage) {
    return {
      vendor: 'openai',
      model: usage.model,
      input: usage.inputTokens,
      output: usage.outputTokens,
      total: usage.totalTokens,
      reasoning: usage.reasoningTokens,
      cached: usage.cachedTokens,
    };
  }
  return {
    input: usage.inputTokens,
    output: usage.outputTokens,
    ...(usage.cacheReadTokens === undefined ? {} : { cached: usage.cacheReadTokens }),
    ...(usage.cacheWriteTokens === undefined ? {} : { cacheWrite: usage.cacheWriteTokens }),
    ...(usage.listCostUsd === undefined ? {} : { listCostUsd: usage.listCostUsd }),
    ...(usage.vendor === 'anthropic' ? { vendor: usage.vendor } : {}),
    ...(usage.model ? { model: usage.model } : {}),
  };
}
