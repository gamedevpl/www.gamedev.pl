// A publish.ts demo ships only the media its code can name.
export function namesMedia(code: string, name: string): boolean {
  const quoted = (text: string) => ['"', "'", '`'].some((q) => code.includes(`${q}${text}${q}`));
  if (quoted(name)) return true;
  // The bundler unquotes plain names: images.sky, { sky: 1 }.
  if (/^\w+$/.test(name) && new RegExp(`\\.${name}(?![\\w$])|(?<![\\w$])${name}\\s*:`).test(code)) return true;
  // Also names built at run time around a prefix or suffix.
  const parts = name.split('-');
  return parts.slice(1).some((_, i) => {
    const prefix = `${parts.slice(0, i + 1).join('-')}-`;
    const suffix = `-${parts.slice(i + 1).join('-')}`;
    return quoted(prefix) || quoted(suffix) || code.includes(`\`${prefix}\${`) || code.includes(`}${suffix}\``);
  });
}

export function namedMedia(entries: Record<string, string>, code: string | null): Record<string, string> {
  if (code === null) return entries;
  return Object.fromEntries(Object.entries(entries).filter(([name]) => namesMedia(code, name)));
}
