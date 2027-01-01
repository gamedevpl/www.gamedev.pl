import type { FastifyInstance } from 'fastify';
import type { CreationLimits, Store } from './store.js';
import { createInternalAuthVerifierFromEnv, type InternalAuthVerifier } from './internal-auth.js';
import { createRemoteCaptureRevokerFromEnv, type RemoteCaptureRevoker } from './remote-capture-brake.js';

// The brake an alert pulls itself. See CC-22 in the plan.

// Pauses lanes only: never raises a cap, never resumes.

// External input picks from this list; `seeding` kills round 0.
const PAUSEABLE = {
  creation: { paused: true },
  editing: { editingPaused: true },
  chat: { chatPaused: true },
  tabComplete: { tabCompletePaused: true },
  // The site mascot: optional, so it rests early.
  assistant: { assistantPaused: true },
  search: { searchPaused: true },
  gate: { gatePaused: true },
  seeding: { seedingMode: 'off' },
  dreams: { dreamsPaused: true },
  // The platform's coding agent: the biggest line on the bill.
  managed: { managedBuilderMode: 'off' },
  // Serving lanes: these cost bytes rather than model calls.
  video: { videoPaused: true },
  media: { mediaLean: true },
  anonymous: { anonymousPaused: true },
  // Writes nothing; remote-capture-brake.ts revokes the job's executors.
  remoteCapture: {},
} as const satisfies Record<string, Partial<CreationLimits>>;

export type PauseableLane = keyof typeof PAUSEABLE;

// Exported so a test walks every lane, not a hand-kept list.
export const PAUSEABLE_LANES = Object.keys(PAUSEABLE) as PauseableLane[];

// Prepaid rounds cover their own cost, so budget pauses spare them.
const SPARES_PAID: Partial<Record<PauseableLane, Partial<CreationLimits>>> = {
  managed: { managedSparesPaid: true },
  gate: { gateSparesPaid: true },
};

// What pausing one lane writes to the operator document.
export function lanePatch(lane: PauseableLane): Partial<CreationLimits> {
  return { ...PAUSEABLE[lane] };
}

export function isPauseableLane(value: unknown): value is PauseableLane {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(PAUSEABLE, value);
}

// GCP labels are lowercase-only, so `tabcomplete` must still name tabComplete.
const LANE_BY_LOWER = new Map(Object.keys(PAUSEABLE).map((lane) => [lane.toLowerCase(), lane as PauseableLane]));

// Both separators: a GCP label cannot hold a comma.
export function parseLanes(raw: unknown): PauseableLane[] {
  if (typeof raw !== 'string') return [];
  const seen = new Set<PauseableLane>();
  for (const part of raw.split(/[,_]/)) {
    const lane = LANE_BY_LOWER.get(part.trim().toLowerCase());
    if (lane) seen.add(lane);
  }
  return [...seen];
}

// `reason` says why nothing paused; the log answers instead of asking.
export type BrakeSkipReason =
  | 'no_incident'
  | 'closed'
  | 'no_lanes_label'
  | 'unrecognised_lanes'
  | 'budget_under_threshold'
  // Forecast over, spend not: warned, never paused.
  | 'forecast_only'
  | 'already_handled';

export interface BrakeNotification {
  lanes: PauseableLane[];
  incidentId?: string;
  policyName?: string;
  state?: string;
  rawLanes?: string;
  reason?: BrakeSkipReason;
  // A routine budget tick under every threshold: expected, not worth a warning.
  quiet?: boolean;
  // Set by the monthly budget until its final, close-everything step.
  sparesPaid?: boolean;
}

const CLOSE_EVERYTHING = 1.5;

// Graded by how far over: the agent first, the pennies last.
export function budgetLanes(spent: number, forecast: number): PauseableLane[] {
  if (spent >= CLOSE_EVERYTHING) return Object.keys(PAUSEABLE) as PauseableLane[];
  if (spent >= 1.25) return ['managed', 'seeding', 'dreams', 'gate', 'remoteCapture', 'assistant', 'video', 'media'];
  if (spent >= 1) return ['managed', 'seeding', 'dreams', 'gate', 'remoteCapture', 'assistant'];
  if (forecast >= 1) return ['managed'];
  return [];
}

// Budgets tick every ~20 min; a name may carry `lanes=` (see script).
export function lanesFromBudget(body: unknown): BrakeNotification | undefined {
  const budget = body as Record<string, unknown> | undefined;
  if (!budget || typeof budget !== 'object' || typeof budget.budgetDisplayName !== 'string') return undefined;
  const policyName = budget.budgetDisplayName;
  const ratio = (key: string) => (typeof budget[key] === 'number' ? (budget[key] as number) : 0);
  const spent = ratio('alertThresholdExceeded');
  const forecast = ratio('forecastThresholdExceeded');
  const rawLanes = /\blanes=([A-Za-z_,]+)/.exec(policyName)?.[1];
  const named = rawLanes === undefined ? undefined : parseLanes(rawLanes);
  // The interval keeps next month's first trip distinct from this one.
  const interval = typeof budget.costIntervalStart === 'string' ? `:${budget.costIntervalStart}` : '';

  if (named) {
    // A typo pauses nothing ever, so say so before any forecast wording.
    if (named.length === 0 && Math.max(spent, forecast) >= 1) {
      return { lanes: [], policyName, rawLanes, reason: 'unrecognised_lanes' };
    }
    // Named lanes wait for real spend, never a forecast.
    if (spent < 1) {
      if (forecast >= 1) return { lanes: [], policyName, rawLanes, reason: 'forecast_only' };
      return { lanes: [], policyName, reason: 'budget_under_threshold', quiet: true };
    }
    return { lanes: named, incidentId: `budget:${policyName}${interval}:spent:${spent}`, policyName, rawLanes };
  }

  const lanes = budgetLanes(spent, forecast);
  if (lanes.length === 0) return { lanes, policyName, reason: 'budget_under_threshold', quiet: true };
  const basis = spent >= 1 ? `spent:${spent}` : `forecast:${forecast}`;
  const sparesPaid = spent < CLOSE_EVERYTHING;
  return { lanes, incidentId: `budget:${policyName}${interval}:${basis}`, policyName, sparesPaid };
}

// An unrecognised lane pauses nothing, which is right.
export function lanesFromNotification(body: unknown): BrakeNotification {
  const fromBudget = lanesFromBudget(body);
  if (fromBudget) return fromBudget;
  const incident = (body as { incident?: Record<string, unknown> } | undefined)?.incident;
  if (!incident || typeof incident !== 'object') return { lanes: [], reason: 'no_incident' };
  const state = typeof incident.state === 'string' ? incident.state : undefined;
  const policyName = typeof incident.policy_name === 'string' ? incident.policy_name : undefined;
  const incidentId = typeof incident.incident_id === 'string' ? incident.incident_id : undefined;
  const context = {
    ...(incidentId ? { incidentId } : {}),
    ...(policyName ? { policyName } : {}),
    ...(state ? { state } : {}),
  };
  // A closing notification must never pause anything.
  if (state !== undefined && state !== 'OPEN' && state !== 'open') return { lanes: [], ...context, reason: 'closed' };
  const labels = incident.policy_user_labels ?? incident.policyUserLabels;
  const rawLanes = (labels as Record<string, unknown> | undefined)?.lanes;
  if (typeof rawLanes !== 'string') return { lanes: [], ...context, reason: 'no_lanes_label' };
  const lanes = parseLanes(rawLanes);
  if (lanes.length === 0) return { lanes: [], ...context, rawLanes, reason: 'unrecognised_lanes' };
  return { lanes, ...context, rawLanes };
}

// Pub/Sub push wraps the payload as base64.
export function decodePushEnvelope(body: unknown): unknown {
  const data = (body as { message?: { data?: unknown } } | undefined)?.message?.data;
  if (typeof data !== 'string') return body;
  try {
    return JSON.parse(Buffer.from(data, 'base64').toString('utf8'));
  } catch {
    return undefined;
  }
}

const HANDLED_INCIDENTS_KEPT = 20;

export interface SpendBrakeRoutesOptions {
  store?: Store;
  // Both default from env; unset means deny-all and no revoker.
  internalAuthVerifier?: InternalAuthVerifier;
  revokeRemoteCapture?: RemoteCaptureRevoker;
  stopSpectators?: (incident: string) => Promise<boolean>;
}

export async function registerSpendBrakeRoutes(app: FastifyInstance, options: SpendBrakeRoutesOptions): Promise<void> {
  const verifier = options.internalAuthVerifier ?? createInternalAuthVerifierFromEnv(process.env, 'spendBrake');
  const revokeRemoteCapture =
    'revokeRemoteCapture' in options ? options.revokeRemoteCapture : createRemoteCaptureRevokerFromEnv(process.env);
  app.post(
    '/api/internal/spend-brake',
    { config: { rateLimit: { max: 60, timeWindow: '1 hour' } } },
    async (request, reply) => {
      if (!(await verifier.verify(request.headers.authorization))) {
        return reply.status(401).send({ error: 'unauthorized' });
      }
      const { store } = options;
      if (!store) return reply.status(503).send({ error: 'the spend brake is not configured' });

      const payload = decodePushEnvelope(request.body);
      const { lanes, incidentId, policyName, state, rawLanes, reason, quiet, sparesPaid } =
        lanesFromNotification(payload);
      // Dedicated incidents never write creation limits or pause another lane.
      if (rawLanes === 'spectators' && state?.toLowerCase() === 'open' && incidentId) {
        if (!options.stopSpectators) return reply.send({ paused: [], reason: 'spectators_off' });
        try {
          if (!(await options.stopSpectators(incidentId))) return reply.send({ paused: [], reason: 'already_handled' });
          return reply.send({ paused: ['spectators'] });
        } catch {
          return reply.status(503).send({ error: 'spectator brake unavailable; retry' });
        }
      }
      if (lanes.length === 0) {
        // Acknowledged, not retried: a redelivery pauses nothing either.
        const message = quiet
          ? 'spend brake heard a budget tick under threshold'
          : reason === 'forecast_only'
            ? 'spend brake heard a named budget forecast over 100%; not pausing until it is spent'
            : 'spend brake fired with no recognised lane';
        request.log[quiet ? 'info' : 'warn'](
          { incidentId, policyName, state, rawLanes, reason, decoded: payload !== undefined },
          message,
        );
        return reply.send({ paused: [], reason });
      }

      // Tracked apart, so a failed revoke retries while the pause stands.
      const revokeKey =
        lanes.includes('remoteCapture') && revokeRemoteCapture && incidentId ? `${incidentId}:revoked` : undefined;
      const revoke = async (): Promise<boolean> => {
        if (!lanes.includes('remoteCapture')) return true;
        if (!revokeRemoteCapture) {
          request.log.error({ incidentId }, 'spend brake named remoteCapture but no revoker is configured');
          return true;
        }
        try {
          const { removed } = await revokeRemoteCapture();
          request.log.error({ incidentId, removed }, 'spend brake revoked remote capture executors');
        } catch (error) {
          request.log.error({ incidentId, err: error }, 'spend brake could not revoke remote capture executors');
          return false;
        }
        if (revokeKey) {
          const latest = (await store.getCreationLimits())?.handledBrakeIncidents ?? [];
          const handledBrakeIncidents = [...latest.slice(-(HANDLED_INCIDENTS_KEPT - 1)), revokeKey];
          await store.setCreationLimits({ handledBrakeIncidents }, `alert:${revokeKey}`);
        }
        return true;
      };

      // Same alert again: a resume after it was a decision.
      const stored = await store.getCreationLimits();
      const handled = stored?.handledBrakeIncidents ?? [];
      if (incidentId && handled.includes(incidentId)) {
        if (revokeKey && !handled.includes(revokeKey)) {
          if (!(await revoke())) return reply.status(503).send({ error: 'remote capture revoke failed; retry' });
          return reply.send({ paused: [], revoked: true, reason: 'already_handled' });
        }
        request.log.info({ incidentId, policyName }, 'spend brake already handled this alert');
        return reply.send({ paused: [], reason: 'already_handled' });
      }

      // Kept per alert, bounded: one budget must not forget another.
      const patch: Partial<CreationLimits> = incidentId
        ? { handledBrakeIncidents: [...handled.slice(-(HANDLED_INCIDENTS_KEPT - 1)), incidentId] }
        : {};
      for (const lane of lanes) Object.assign(patch, PAUSEABLE[lane], sparesPaid ? SPARES_PAID[lane] : {});
      await store.setCreationLimits(patch, `alert:${incidentId ?? 'unknown'}`);
      request.log.error({ incidentId, policyName, lanes }, 'spend brake pulled by a monitoring alert');
      // A 503 makes Pub/Sub redeliver; the pause is already recorded.
      if (!(await revoke()))
        return reply.status(503).send({ paused: lanes, error: 'remote capture revoke failed; retry' });
      return reply.send({ paused: lanes });
    },
  );
}
