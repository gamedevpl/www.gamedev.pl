import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { revertGameVersion } from '../../submissionApi.js';

export type RevertedBuild = { version: string; token?: string; roundOpened?: number };

export function useRevertBuild(slug: string | undefined, onReverted?: (result: RevertedBuild) => void) {
  const { t } = useTranslation();
  const [revertingVersion, setRevertingVersion] = useState<string | null>(null);
  const [revertError, setRevertError] = useState<string | null>(null);
  const [revertSuccess, setRevertSuccess] = useState<string | null>(null);

  const revert = async (version: string) => {
    if (!slug || revertingVersion) return;
    setRevertingVersion(version);
    setRevertError(null);
    setRevertSuccess(null);
    try {
      const outcome = await revertGameVersion(slug, version);
      setRevertSuccess(t('studioPanel.buildHistory.revertSuccess', { version }));
      onReverted?.({ version, token: outcome.token, roundOpened: outcome.roundOpened });
    } catch (err) {
      setRevertError(err instanceof Error ? err.message : String(err));
    } finally {
      setRevertingVersion(null);
    }
  };

  return { revertingVersion, revertError, revertSuccess, revert };
}
