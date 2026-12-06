import { useEffect, useState } from 'react';
import { WasmModuleViewer } from './WasmModuleViewer.js';
import { encodeWasmBytes } from './wasmModuleInfo.js';
import { previewMediaType } from '@gamedevpl/contract';

type Label = keyof (typeof import('../../i18n/locales/en.json'))['assetPreview'];

type Preview = { url: string } | { base64: string };

function decodeSource(content: string, type: string) {
  const raw = atob(content);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = raw.charCodeAt(i);
  return new Blob([bytes], { type });
}

export function SourceAssetPreview({
  path,
  content,
  load,
  size,
  label,
  locale,
}: {
  path: string;
  content?: string;
  load?: (signal: AbortSignal) => Promise<Blob>;
  size?: number;
  label: (key: Label) => string;
  locale?: string;
}) {
  const type = previewMediaType(path);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [bytes, setBytes] = useState<number>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let url: string | undefined;
    setPreview(null);
    setBytes(undefined);
    setFailed(false);
    if (!type) return;
    async function read(mime: string) {
      let blob = load ? await load(controller.signal) : decodeSource(content ?? '', mime);
      // Older local checkouts wrote the encoded transport text to disk.
      if (load && (mime === 'application/wasm' || mime === 'audio/mpeg')) {
        const prefix = await blob.slice(0, 8).text();
        if (/^(?:AGFzbQ|SUQz|\/\/[uUvVtTsS])/.test(prefix)) blob = decodeSource(await blob.text(), mime);
      }
      if (controller.signal.aborted) return;
      setBytes(blob.size);
      if (mime === 'application/wasm') {
        const buffer = await blob.arrayBuffer();
        if (!controller.signal.aborted) setPreview({ base64: encodeWasmBytes(new Uint8Array(buffer)) });
      } else {
        url = URL.createObjectURL(blob);
        setPreview({ url });
      }
    }
    void read(type).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [path, content, load, type]);

  if (preview && 'base64' in preview)
    return (
      <div className="code-editor is-wasm">
        <WasmModuleViewer path={path} base64={preview.base64} />
      </div>
    );

  const length = bytes ?? size;
  const formatSize = (value: number) =>
    new Intl.NumberFormat(locale, { style: 'unit', unit: 'byte', unitDisplay: 'short' }).format(value);
  const format = type ?? /\.([^./]+)$/.exec(path)?.[1].toUpperCase();
  const details = [format, length !== undefined ? formatSize(length) : undefined].filter(Boolean).join(' · ');
  return (
    <section className="source-asset-preview" aria-label={path}>
      <strong>{path.split('/').pop()}</strong>
      {details && <small>{details}</small>}
      {!type || failed || !preview ? (
        <p role="status">{!type ? label('unsupported') : failed ? label('unavailable') : label('loading')}</p>
      ) : type.startsWith('audio/') ? (
        <audio controls preload="metadata" aria-label={path} src={preview.url} onError={() => setFailed(true)} />
      ) : type.startsWith('video/') ? (
        <video
          controls
          playsInline
          preload="metadata"
          aria-label={path}
          src={preview.url}
          onError={() => setFailed(true)}
        />
      ) : (
        <img alt={path} src={preview.url} onError={() => setFailed(true)} />
      )}
    </section>
  );
}
