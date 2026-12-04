/**
 * Menu items by category, in the order the API returned them (it sorts by
 * category, then the shop's sort order). Used by the read-only e-menu.
 *
 * @param items - Menu items as `/fnb/menu` returns them.
 * @returns One `[category, items]` pair per category, first appearance first.
 */
export function groupMenuByCategory<T extends { category: string }>(items: readonly T[]): Array<[category: string, items: T[]]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const list = map.get(item.category);
    if (list) list.push(item);
    else map.set(item.category, [item]);
  }
  return Array.from(map.entries());
}
