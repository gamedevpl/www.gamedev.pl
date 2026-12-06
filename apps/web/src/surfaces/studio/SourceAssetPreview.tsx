import { useEffect, useState } from 'react';
import { previewMediaType } from '@gamedevpl/contract';

type Label = keyof (typeof import('../../i18n/locales/en.json'))['assetPreview'];

type Preview =
  { url: string } | { imports: WebAssembly.ModuleImportDescriptor[]; exports: WebAssembly.ModuleExportDescriptor[] };

function WasmSymbols({
  title,
  symbols,
  more,
}: {
  title: string;
  symbols: (WebAssembly.ModuleImportDescriptor | WebAssembly.ModuleExportDescriptor)[];
  more: string;
}) {
  const [limit, setLimit] = useState(50);
  return (
    <details open={symbols.length > 0}>
      <summary>
        {title} ({symbols.length})
      </summary>
      <ul>
        {symbols.slice(0, limit).map((symbol, index) => (
          <li key={index}>
            <code>
              {'module' in symbol ? symbol.module + '.' : ''}
              {symbol.name}
            </code>{' '}
            · {symbol.kind}
          </li>
        ))}
      </ul>
      {limit < symbols.length && (
        <button type="button" onClick={() => setLimit(limit + 50)}>
          {more}
        </button>
      )}
    </details>
  );
}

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
        const module = await WebAssembly.compile(await blob.arrayBuffer());
        if (!controller.signal.aborted)
          setPreview({ imports: WebAssembly.Module.imports(module), exports: WebAssembly.Module.exports(module) });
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
      ) : 'imports' in preview ? (
        <div>
          <strong>WebAssembly</strong>
          <WasmSymbols title={label('exports')} symbols={preview.exports} more={label('more')} />
          <WasmSymbols title={label('imports')} symbols={preview.imports} more={label('more')} />
        </div>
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
