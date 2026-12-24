// Which cards of the gear page are open; compare is not on every page. A choice of the player is stored; the page may also open a card for now.
export const CARDS = ['overview', 'compare', 'basic', 'stats', 'rates', 'debuffs', 'sources', 'detail', 'total', 'procat', 'todo'];
/** Sources (ids of the source table) whose list of single items is folded, with only the sum in sight. */
export const FOLDED_LISTS = ['skill', 'talent', 'arcana', 'farm', 'totem'];
export const listFold = (id) => `list-${id}`;
/** Parts inside a card that start folded at every width. */
export const INNER = ['otherStats', 'otherColumns', 'rateParts', 'musicParts', 'debuffParts', 'setNumbers', 'setItems', 'unreadKeys', ...FOLDED_LISTS.map(listFold)];
const OPEN_WHEN_NARROW = ['overview'];
const KEY = 'mw-gear-folds';

function read(storage) {
  try {
    const saved = JSON.parse(storage.getItem(KEY));
    return Object.fromEntries([...CARDS, ...INNER].filter((id) => typeof saved[id] === 'boolean').map((id) => [id, saved[id]]));
  } catch { return {}; } // no storage, or not ours
}

/** storage: localStorage or null. narrow: the cards are in one column. */
export function createFolds(storage) {
  const chosen = read(storage);
  const now = { ...chosen };
  return {
    isOpen: (id, narrow) => now[id] ?? (!INNER.includes(id) && (!narrow || OPEN_WHEN_NARROW.includes(id))),
    set(id, open) {
      now[id] = open;
      chosen[id] = open;
      try { storage.setItem(KEY, JSON.stringify(chosen)); } catch { /* works for this visit only */ }
    },
    show(id) { now[id] = true; },
  };
}
