import type { SourceDeliveryServiceOptions } from './source-delivery.js';

// Starts the gate for a stored delivery; never throws, always logs.
export async function startDeliveryGate(
  options: Pick<SourceDeliveryServiceOptions, 'onSourcesDelivered' | 'log'>,
  input: { jobId: number; slug: string; version: string; mode: 'preview' | 'publish' },
): Promise<{ buildId?: string; gateStarted: boolean }> {
  let gate: { buildId?: string; accepted?: boolean } | void = undefined;
  let gateError: unknown;
  try {
    gate = await options.onSourcesDelivered?.({
      jobId: input.jobId,
      slug: input.slug,
      version: input.version,
      ...(input.mode === 'preview' ? { mode: 'preview' as const } : {}),
    });
  } catch (error) {
    gateError = error;
  }
  const buildId = gate && typeof gate === 'object' && typeof gate.buildId === 'string' ? gate.buildId : undefined;
  const gateStarted = Boolean(buildId || (gate && typeof gate === 'object' && gate.accepted === true));
  if (!gateStarted) {
    const reason = gateError ? 'trigger_threw' : options.onSourcesDelivered ? 'trigger_refused' : 'no_trigger';
    options.log?.warn?.(
      {
        ...(gateError ? { err: gateError } : {}),
        jobId: input.jobId,
        slug: input.slug,
        version: input.version,
        mode: input.mode,
        reason,
      },
      'delivery gate not started',
    );
  }
  return { ...(buildId ? { buildId } : {}), gateStarted };
}
