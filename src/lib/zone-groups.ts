import type { ListItem } from '@/lib/list-items';

export type ZoneGroup = { zone: ListItem['zone']; items: ListItem[] };

/**
 * The items under their zones, in route order; inside a zone they keep the order given. Every item is in
 * exactly one group. A copy saved by an earlier version has no positions: its zones then follow the order
 * of their first item, until the list is loaded again.
 */
export function groupByZone(items: ListItem[]): ZoneGroup[] {
  const byZone = new Map<string, ZoneGroup>();
  for (const item of items) {
    const group = byZone.get(item.zone.id);
    if (group) {
      group.items.push(item);
    } else {
      byZone.set(item.zone.id, { zone: item.zone, items: [item] });
    }
  }

  const groups = [...byZone.values()];
  if (groups.some(({ zone }) => zone.position === undefined)) {
    return groups;
  }
  return groups.sort((a, b) => (a.zone.position ?? 0) - (b.zone.position ?? 0));
}
