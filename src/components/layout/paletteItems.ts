/** One thing the quick search can find and do */
export interface PaletteItem {
  id: string;
  group: string;
  title: string;
  /** Short text behind the title */
  note?: string;
  /** More words it can be found by */
  words?: string;
  /** Colors shown as a small swatch */
  colors?: string[];
  run: () => void;
}

const FILLER = new Set(['a', 'an', 'the', 'my', 'for', 'of', 'to', 'with', 'and', 'open', 'show', 'use', 'make']);

function plain(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
}

/**
 * Best matches first. Every word has to be found: in the title it counts more than in the other text,
 * and at the start of a word more than inside one.
 */
export function rankItems(items: PaletteItem[], query: string, limitPerGroup: number): PaletteItem[] {
  const all = plain(query).split(/\s+/).filter(Boolean);
  const words = all.filter((w) => !FILLER.has(w));
  const wanted = words.length ? words : all;
  if (!wanted.length) return [];
  const phrase = plain(query).trim();
  const scored: Array<{ item: PaletteItem; score: number }> = [];
  for (const item of items) {
    const title = plain(item.title);
    const rest = plain(`${item.note ?? ''} ${item.words ?? ''} ${item.group}`);
    let score = title === phrase ? 20 : title.startsWith(phrase) ? 8 : 0;
    for (const w of wanted) {
      const at = title.indexOf(w);
      if (at === 0 || (at > 0 && !/[\p{L}\p{N}]/u.test(title[at - 1]))) score += 6;
      else if (at > 0 && w.length > 2) score += 3;
      else if (rest.split(/[^\p{L}\p{N}]+/u).some((r) => r.startsWith(w))) score += 1;
      else {
        score = -1;
        break;
      }
    }
    if (score > 0) scored.push({ item, score });
  }
  scored.sort((a, b) => b.score - a.score || a.item.title.length - b.item.title.length);

  // Groups stay together, the one with the best match first
  const groups = new Map<string, PaletteItem[]>();
  for (const { item } of scored) {
    const list = groups.get(item.group) ?? [];
    if (list.length < limitPerGroup) list.push(item);
    groups.set(item.group, list);
  }
  return [...groups.values()].flat();
}
