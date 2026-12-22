/** Game metadata text `KEY:type:value;…` as { KEY: value }; values stay strings. */
export function parseMeta(text) {
  const out = Object.create(null);
  if (typeof text !== 'string') return { ...out };
  for (const token of text.split(';')) {
    const parts = token.split(':');
    if (parts.length >= 3) out[parts[0]] = parts.slice(2).join(':');
  }
  return { ...out };
}
