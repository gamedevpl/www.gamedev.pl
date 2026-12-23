import { useCallback, useEffect, useState, type MutableRefObject } from 'react';
import type { StudioMode } from '@gamedevpl/contract';
import { sealPreview } from '../../submissionApi.js';
import { recordStudioPublishCtaClicked } from '../../visitTelemetry.js';
import type { StudioEditHandle, StudioEditSubTab, StudioPublishStateUpdate } from './studioEditHandle.js';
import type { StudioSubmitTarget } from './studioPublishState.js';
import { isEditorMode } from './studioModes.js';
import { pokeStudioStatus } from './studioStatusStore.js';

export type SubmitConfirmContext = {
  gameToken: string;
  mode: StudioMode;
  editSubTab: StudioEditSubTab;
  mediaToken: string;
  target: StudioSubmitTarget;
  tag: string | null;
  changes: string[];
};

// Owns submit confirm dialog state, context binding, and async retry updates.
export function useStudioSubmitConfirm({
  gameToken,
  mode,
  activeEditSubTab,
  mediaToken,
  language,
  submitEnabled,
  submitUnavailableMessage,
  submitTarget,
  draftTag,
  editHandleRef,
}: {
  gameToken: string;
  mode: StudioMode;
  activeEditSubTab: StudioEditSubTab;
  mediaToken: string;
  language: string;
  submitEnabled: boolean;
  submitUnavailableMessage: string;
  submitTarget: StudioSubmitTarget;
  draftTag?: string | null;
  editHandleRef: MutableRefObject<StudioEditHandle | null>;
}) {
  const [submitConfirm, setSubmitConfirm] = useState<SubmitConfirmContext | null>(null);
  const [submitBusy, setSubmitBusy] = useState(false);
  const [submitWaiting, setSubmitWaiting] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  // Stays true until the page closes, to say what follows.
  const [submitSent, setSubmitSent] = useState(false);

  useEffect(() => {
    if (!submitConfirm) return;
    if (
      submitConfirm.gameToken !== gameToken ||
      submitConfirm.mode !== mode ||
      submitConfirm.editSubTab !== activeEditSubTab ||
      submitConfirm.mediaToken !== mediaToken
    ) {
      setSubmitConfirm(null);
      setSubmitWaiting(null);
      setSubmitError(null);
    }
  }, [submitConfirm, gameToken, mode, activeEditSubTab, mediaToken]);

  const openSubmitConfirm = useCallback(() => {
    setSubmitError(null);
    setSubmitSent(false);
    setSubmitWaiting(null);
    const summary = isEditorMode(mode) ? editHandleRef.current?.describeChanges?.() : undefined;
    setSubmitConfirm({
      gameToken,
      mode,
      editSubTab: activeEditSubTab,
      mediaToken,
      target: submitTarget,
      tag: summary?.versionTag ?? draftTag ?? null,
      changes: summary?.items ?? [],
    });
  }, [gameToken, mode, activeEditSubTab, mediaToken, submitTarget, draftTag, editHandleRef]);

  const closeSubmitConfirm = useCallback(() => {
    setSubmitConfirm(null);
    setSubmitWaiting(null);
    setSubmitError(null);
  }, []);

  const confirmSubmit = useCallback(async () => {
    if (
      !submitConfirm ||
      submitConfirm.gameToken !== gameToken ||
      submitConfirm.mode !== mode ||
      submitConfirm.editSubTab !== activeEditSubTab ||
      submitConfirm.mediaToken !== mediaToken
    ) {
      closeSubmitConfirm();
      return;
    }
    if (!submitEnabled) {
      setSubmitWaiting(null);
      setSubmitError(editHandleRef.current?.disabledReason?.() ?? submitUnavailableMessage);
      return;
    }
    setSubmitBusy(true);
    setSubmitWaiting(null);
    setSubmitError(null);
    recordStudioPublishCtaClicked('bar');
    try {
      if (isEditorMode(submitConfirm.mode)) {
        if (!editHandleRef.current) return;
        const result = await editHandleRef.current.publish();
        if (!result.ok) {
          if (result.waiting) setSubmitWaiting(result.error);
          else setSubmitError(result.error);
          return;
        }
      } else {
        await sealPreview(submitConfirm.mediaToken);
      }
      pokeStudioStatus(submitConfirm.mediaToken, language);
      setSubmitSent(true);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitBusy(false);
    }
  }, [
    submitConfirm,
    submitEnabled,
    submitUnavailableMessage,
    gameToken,
    mode,
    activeEditSubTab,
    mediaToken,
    editHandleRef,
    language,
    closeSubmitConfirm,
  ]);

  const handleEditorPublishStateChange = useCallback(
    (update: StudioPublishStateUpdate) => {
      if (update.kind === 'waiting') {
        setSubmitError(null);
        setSubmitWaiting(update.message);
        return;
      }
      if (update.kind === 'published') {
        pokeStudioStatus(mediaToken, language);
        setSubmitWaiting(null);
        setSubmitError(null);
        setSubmitSent(true);
        return;
      }
      setSubmitWaiting(null);
      setSubmitError(update.message);
    },
    [mediaToken, language],
  );

  return {
    submitConfirm,
    submitBusy,
    submitWaiting,
    submitError,
    submitSent,
    openSubmitConfirm,
    closeSubmitConfirm,
    confirmSubmit,
    handleEditorPublishStateChange,
  };
}
