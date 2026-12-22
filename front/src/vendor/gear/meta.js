/** Game metadata text `KEY:type:value;…` as { KEY: value }; values stay strings. keys: a list of keys.js, others are dropped. */
export function parseMeta(text, keys) {
  const out = Object.create(null);
  if (typeof text !== 'string') return { ...out };
  for (const token of text.split(';')) {
    const parts = token.split(':');
    if (parts.length >= 3 && keys.test(parts[0])) out[parts[0]] = parts.slice(2).join(':');
  }
  return { ...out };
}
