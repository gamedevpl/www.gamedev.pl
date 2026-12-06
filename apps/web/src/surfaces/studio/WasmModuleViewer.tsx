import { useMemo, useRef, useState } from 'react';
import {
  decodeWasmBase64,
  DEFAULT_WASM_VIEWER_LABELS,
  encodeWasmBytes,
  formatByteSize,
  hasWasmMagic,
  inspectWasmBase64,
  WASM_MAX_FILE_BYTES,
  WASM_PAGE_BYTES,
  type WasmViewerLabels,
} from './wasmModuleInfo.js';

export interface WasmModuleViewerProps {
  path: string;
  base64: string;
  editable?: boolean;
  onReplace?: (nextBase64: string) => void;
  labels?: Partial<WasmViewerLabels>;
}

export function WasmModuleViewer({ path, base64, editable = false, onReplace, labels }: WasmModuleViewerProps) {
  const l = { ...DEFAULT_WASM_VIEWER_LABELS, ...labels };
  const inputRef = useRef<HTMLInputElement>(null);
  const [replaceError, setReplaceError] = useState<string | null>(null);
  const info = useMemo(() => inspectWasmBase64(base64), [base64]);

  const fileName = path.split('/').pop() || 'module.wasm';
  const memoryText =
    info.memories.length === 0
      ? l.none
      : info.memories
          .map((m) => {
            const init = formatByteSize(m.initialPages * WASM_PAGE_BYTES);
            const max = m.maxPages !== null ? ` / ${formatByteSize(m.maxPages * WASM_PAGE_BYTES)}` : '';
            return `${m.initialPages} ${l.pagesUnit} (${init}${max})`;
          })
          .join(', ');

  function handleDownload() {
    const raw = decodeWasmBase64(base64);
    if (!raw) return;
    const copy = new Uint8Array(raw.byteLength);
    copy.set(raw);
    const blob = new Blob([copy], { type: 'application/wasm' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function handleFileSelected(file: File | null) {
    if (!file || !onReplace) return;
    setReplaceError(null);
    if (file.size > WASM_MAX_FILE_BYTES) {
      setReplaceError(l.replaceTooLarge);
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!hasWasmMagic(bytes)) {
      setReplaceError(l.replaceInvalid);
      return;
    }
    onReplace(encodeWasmBytes(bytes));
  }

  return (
    <section className="wasm-viewer" aria-label={path} data-testid="wasm-module-viewer">
      <header className="wasm-viewer-head">
        <div className="wasm-viewer-title-group">
          <div className="wasm-viewer-title-row">
            <span className={`wasm-viewer-badge${info.valid ? '' : ' is-invalid'}`}>
              {info.valid ? `WASM v${info.version}` : 'WASM'}
            </span>
            <strong className="wasm-viewer-path">{path}</strong>
          </div>
          <p className="wasm-viewer-sub">{l.subtitle}</p>
        </div>
        <div className="wasm-viewer-actions">
          <button type="button" className="wasm-viewer-btn" onClick={handleDownload} disabled={!info.bytes}>
            {l.download}
          </button>
          {editable && onReplace ? (
            <>
              <input
                ref={inputRef}
                type="file"
                accept=".wasm,application/wasm"
                hidden
                onChange={(event) => {
                  const picked = event.target.files?.[0] ?? null;
                  event.target.value = '';
                  void handleFileSelected(picked);
                }}
              />
              <button type="button" className="wasm-viewer-btn is-primary" onClick={() => inputRef.current?.click()}>
                {l.replace}
              </button>
            </>
          ) : null}
        </div>
      </header>

      {!info.valid ? (
        <div className="wasm-viewer-alert" role="alert">
          {l.invalidBanner}: {info.error}
        </div>
      ) : null}
      {replaceError ? (
        <div className="wasm-viewer-alert" role="alert">
          {replaceError}
        </div>
      ) : null}

      <dl className="wasm-viewer-stats">
        <div className="wasm-viewer-stat">
          <dt>{l.size}</dt>
          <dd>{formatByteSize(info.bytes)}</dd>
        </div>
        <div className="wasm-viewer-stat">
          <dt>{l.functions}</dt>
          <dd>{info.functionCount}</dd>
        </div>
        <div className="wasm-viewer-stat">
          <dt>{l.exports}</dt>
          <dd>{info.exports.length}</dd>
        </div>
        <div className="wasm-viewer-stat">
          <dt>{l.memory}</dt>
          <dd>{memoryText}</dd>
        </div>
      </dl>

      {info.sections.length > 0 ? (
        <div className="wasm-viewer-block">
          <h3 className="wasm-viewer-heading">{l.sections}</h3>
          <ul className="wasm-viewer-sections">
            {info.sections.map((section, index) => {
              const pct = info.bytes > 0 ? Math.max(1, Math.round((section.bytes / info.bytes) * 100)) : 0;
              return (
                <li key={`${section.id}-${index}`} className="wasm-viewer-section-row">
                  <span className="wasm-viewer-section-name">
                    {section.customName ? `${section.name} (${section.customName})` : section.name}
                  </span>
                  <span className="wasm-viewer-section-bar" aria-hidden="true">
                    <span className="wasm-viewer-section-fill" style={{ width: `${pct}%` }} />
                  </span>
                  <span className="wasm-viewer-section-size">{formatByteSize(section.bytes)}</span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      <div className="wasm-viewer-columns">
        <div className="wasm-viewer-block">
          <h3 className="wasm-viewer-heading">
            {l.exports} ({info.exports.length})
          </h3>
          {info.exports.length === 0 ? (
            <p className="wasm-viewer-empty">{l.none}</p>
          ) : (
            <ul className="wasm-viewer-symbols">
              {info.exports.map((exp, index) => (
                <li key={`${exp.kind}-${exp.name}-${index}`} className="wasm-viewer-symbol">
                  <span className={`wasm-viewer-kind is-${exp.kind}`}>{exp.kind}</span>
                  <code>{exp.name}</code>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="wasm-viewer-block">
          <h3 className="wasm-viewer-heading">
            {l.imports} ({info.imports.length})
          </h3>
          {info.imports.length === 0 ? (
            <p className="wasm-viewer-empty">{l.none}</p>
          ) : (
            <ul className="wasm-viewer-symbols">
              {info.imports.map((imp, index) => (
                <li key={`${imp.module}-${imp.name}-${index}`} className="wasm-viewer-symbol">
                  <span className={`wasm-viewer-kind is-${imp.kind}`}>{imp.kind}</span>
                  <code>
                    {imp.module}.{imp.name}
                  </code>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
