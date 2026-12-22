// Held code drafts kept across platform-agent lockouts and tab unmounts.

const heldDraftsBySlug = new Map<string, Record<string, string>>();

export function getCodeSurfaceHeldDrafts(slug: string): Record<string, string> {
  return heldDraftsBySlug.get(slug) ?? {};
}

export function setCodeSurfaceHeldDrafts(slug: string, heldDrafts: Record<string, string>): void {
  if (Object.keys(heldDrafts).length === 0) heldDraftsBySlug.delete(slug);
  else heldDraftsBySlug.set(slug, heldDrafts);
}

export function resetCodeSurfaceHeldDrafts(): void {
  heldDraftsBySlug.clear();
}
