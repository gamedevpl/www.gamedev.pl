import { afterEach, describe, expect, it } from 'vitest';
import {
  VisitSession,
  recordSettingsModalOpened,
  recordStudioDetailsPaneOpened,
  recordStudioPublishCtaClicked,
  setVisitSessionForTesting,
  type VisitTelemetrySend,
} from './visitTelemetry.js';

function capture() {
  const batches: Parameters<VisitTelemetrySend>[0][] = [];
  const send: VisitTelemetrySend = (body) => batches.push(body);
  return { batches, send };
}

afterEach(() => {
  setVisitSessionForTesting(null);
});

describe('studio UI baseline visit recorders', () => {
  it('dedupes details panes per visit while separating distinct panes', () => {
    const { batches, send } = capture();
    const session = new VisitSession('v1', 0, send, () => 100);
    setVisitSessionForTesting(session);

    recordStudioDetailsPaneOpened('overview');
    recordStudioDetailsPaneOpened('overview');
    recordStudioDetailsPaneOpened('stats');
    recordStudioDetailsPaneOpened('build');
    session.flush();

    const events = batches.flatMap((batch) => batch.events);
    expect(events).toEqual([
      { type: 'studio_details_pane_opened', pane: 'overview', msSinceStart: 100 },
      { type: 'studio_details_pane_opened', pane: 'stats', msSinceStart: 100 },
      { type: 'studio_details_pane_opened', pane: 'build', msSinceStart: 100 },
    ]);
    expect(Object.keys(events[0]!)).toEqual(['type', 'pane', 'msSinceStart']);
  });

  it('dedupes publish CTA clicks per surface and resets on a new session', () => {
    const first = capture();
    const session1 = new VisitSession('v1', 0, first.send, () => 50);
    setVisitSessionForTesting(session1);

    recordStudioPublishCtaClicked('history');
    recordStudioPublishCtaClicked('history');
    recordStudioPublishCtaClicked('editor');
    recordStudioPublishCtaClicked('code');
    session1.flush();

    expect(first.batches.flatMap((b) => b.events)).toEqual([
      { type: 'studio_publish_cta_clicked', via: 'history', msSinceStart: 50 },
      { type: 'studio_publish_cta_clicked', via: 'editor', msSinceStart: 50 },
      { type: 'studio_publish_cta_clicked', via: 'code', msSinceStart: 50 },
    ]);

    const second = capture();
    const session2 = new VisitSession('v2', 0, second.send, () => 75);
    setVisitSessionForTesting(session2);
    recordStudioPublishCtaClicked('editor');
    session2.flush();

    expect(second.batches.flatMap((b) => b.events)).toEqual([
      { type: 'studio_publish_cta_clicked', via: 'editor', msSinceStart: 75 },
    ]);
  });

  it('records each settings modal kind once per visit with no identity fields', () => {
    const { batches, send } = capture();
    const session = new VisitSession('v1', 0, send, () => 25);
    setVisitSessionForTesting(session);

    recordSettingsModalOpened('account_settings');
    recordSettingsModalOpened('account_settings');
    recordSettingsModalOpened('edit_profile');
    session.flush();

    const events = batches.flatMap((b) => b.events);
    expect(events).toEqual([
      { type: 'settings_modal_opened', modal: 'account_settings', msSinceStart: 25 },
      { type: 'settings_modal_opened', modal: 'edit_profile', msSinceStart: 25 },
    ]);
    expect(Object.keys(events[0]!)).toEqual(['type', 'modal', 'msSinceStart']);
  });

  it('is a silent no-op when visit tracking is not active', () => {
    setVisitSessionForTesting(null);
    expect(() => {
      recordStudioDetailsPaneOpened('overview');
      recordStudioPublishCtaClicked('code');
      recordSettingsModalOpened('account_settings');
    }).not.toThrow();
  });
});
