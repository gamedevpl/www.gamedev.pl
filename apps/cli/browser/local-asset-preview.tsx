import { useCallback } from 'react';
import type { CodeAsset } from '@gamedevpl/contract';
import { SourceAssetPreview } from '../../web/src/surfaces/studio/SourceAssetPreview.js';
import { assetPreview } from '../../web/src/i18n/locales/en.json';
import { fetchCodeAsset } from './code-api.js';

export function LocalAssetPreview({
  asset: { path, size, revision },
  projectId,
}: {
  asset: CodeAsset;
  projectId: string;
}) {
  const load = useCallback(
    (signal: AbortSignal) => fetchCodeAsset(projectId, path, revision, signal),
    [projectId, path, revision],
  );
  return (
    <SourceAssetPreview key={path} path={path} size={size} load={load} label={(key) => assetPreview[key]} locale="en" />
  );
}
