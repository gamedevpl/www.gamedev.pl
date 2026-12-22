import type {
  EditorContentDoc,
  EditorDefinition,
  EditorLabel,
  EditorParamValue,
  GameEditorState,
} from '../../studioApi.js';

export type EditorChangeSummary = {
  hasChanges: boolean;
  items: string[];
};

export function editorHasBoard(definition: EditorDefinition | null | undefined, controllerLive: boolean): boolean {
  if (controllerLive) return true;
  if (!definition) return false;
  if (definition.layers && Object.keys(definition.layers).length > 0) return true;
  if (definition.content && Object.keys(definition.content).length > 0) return true;
  return false;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(',')}}`;
}

function formatParamValue(value: EditorParamValue | undefined): string {
  if (value === undefined) return '—';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return String(value);
}

export function computeEditorChangeSummary(
  editor: GameEditorState | null,
  current: EditorContentDoc,
  labelFor: (label: EditorLabel) => string,
): EditorChangeSummary {
  if (!editor) return { hasChanges: false, items: [] };
  const base = editor.content ?? {};
  const items: string[] = [];

  const paramSpecs = editor.definition.params ?? {};
  const baseParams = (base.params ?? {}) as Record<string, EditorParamValue>;
  const currParams = (current.params ?? {}) as Record<string, EditorParamValue>;
  const paramKeys = new Set([...Object.keys(paramSpecs), ...Object.keys(baseParams), ...Object.keys(currParams)]);
  for (const key of paramKeys) {
    const spec = paramSpecs[key];
    const before = baseParams[key] ?? spec?.default;
    const after = currParams[key] ?? spec?.default;
    if (stableStringify(before) !== stableStringify(after)) {
      const label = spec?.label ? labelFor(spec.label) : key;
      items.push(`${label}: ${formatParamValue(before)} → ${formatParamValue(after)}`);
    }
  }

  for (const [key, spec] of Object.entries(editor.definition.content ?? {})) {
    if (stableStringify(base[key] ?? []) !== stableStringify(current[key] ?? [])) {
      const label = labelFor(spec.label) || key;
      items.push(label);
    }
  }

  const layerSpecs = editor.definition.layers ?? {};
  const baseLayers = (base.layers ?? {}) as Record<string, unknown>;
  const currLayers = (current.layers ?? {}) as Record<string, unknown>;
  for (const [key, spec] of Object.entries(layerSpecs)) {
    if (stableStringify(baseLayers[key]) !== stableStringify(currLayers[key])) {
      const label = labelFor(spec.label) || key;
      items.push(label);
    }
  }

  const hasChanges = items.length > 0 || stableStringify(base) !== stableStringify(current);
  return { hasChanges, items };
}
