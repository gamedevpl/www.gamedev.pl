/**
 * Per-operation Firestore write-path cost ratchet.
 *
 *   npm run firestore-write-cost
 *   npm run firestore-write-cost -- "setSubmissionTitle" --write --force
 *   npm run firestore-write-cost -- --write --reseal
 *
 * Polls and writes have separate budgets. Changing one round should read only
 * that submission, its access record and the owner's shelf. The fixture varies
 * rounds, games and editors independently to catch growing costs.
 *
 * Same shape as the read ratchet, and it reuses that module's comparison so the two
 * cannot drift apart. Scope a raise to the operation that grew.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareRouteReads, filterMeasuredRoutes, nextRouteBaseline } from './firestore-read-cost-lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

export const FIRESTORE_WRITE_COST_BASELINE_PATH = path.join(here, 'firestore-write-cost-baseline.json');

/**
 * @param {string} [filePath]
 */
export function loadFirestoreWriteCostBaseline(filePath = FIRESTORE_WRITE_COST_BASELINE_PATH) {
  const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  if (parsed.version !== 1 || typeof parsed.operations !== 'object' || parsed.operations === null) {
    throw new Error(`invalid firestore-write-cost baseline at ${filePath}`);
  }
  return parsed;
}

/** The shared helpers speak `routes`; the file speaks `operations`. */
function asRoutes(baseline) {
  return { routes: baseline?.operations ?? {} };
}

export function baselineCostFor(baseline, operation) {
  return baseline.operations[operation] ?? 0;
}

export function filterMeasuredOperations(measured, filters) {
  return filterMeasuredRoutes(measured, filters);
}

export function compareOperationCosts(baseline, measured, targets) {
  return compareRouteReads(asRoutes(baseline), measured, targets).map(({ route, reads, allowed, isNew }) => ({
    operation: route,
    cost: reads,
    allowed,
    isNew,
  }));
}

/**
 * @param {{ operations: Record<string, number> } | null} baseline
 * @param {Record<string, number>} measured
 * @param {{ force: boolean, reseal: boolean, filters: string[] }} opts
 */
export function nextOperationBaseline(baseline, measured, opts) {
  const { payload, refused, changed } = nextRouteBaseline(baseline ? asRoutes(baseline) : null, measured, opts);
  return {
    payload: { version: 1, operations: payload.routes },
    refused,
    changed: changed.map(({ route, from, to }) => ({ operation: route, from, to })),
  };
}
