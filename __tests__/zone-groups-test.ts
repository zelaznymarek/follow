import type { ListItem } from '@/lib/list-items';
import { groupByZone } from '@/lib/zone-groups';

const DAIRY = { id: 'dairy', name: 'Dairy', position: 7 };
const BAKERY = { id: 'bakery', name: 'Bakery', position: 2 };
const FROZEN = { id: 'frozen', name: 'Frozen', position: 10 };

function item(id: string, zone: ListItem['zone'], mark: ListItem['mark'] = null): ListItem {
  return {
    id,
    quantity: null,
    product: { id: `product-${id}`, name: id },
    zone,
    mark,
    markedAt: mark && '2026-12-28T12:00:00Z',
  };
}

/** Each group as its zone id and its item ids, so a lost or repeated item is seen. */
function outline(items: ListItem[]) {
  return groupByZone(items).map((group) => [group.zone.id, group.items.map(({ id }) => id)]);
}

// The expected groups are written by hand, never computed.
describe('groupByZone', () => {
  test('zones follow the route, also across gaps, and items keep the order they were added', () => {
    const items = [
      item('yoghurt', DAIRY),
      item('peas', FROZEN),
      item('bread', BAKERY),
      item('butter', DAIRY, 'bought'),
      item('rolls', BAKERY, 'unavailable'),
      item('milk', DAIRY),
    ];

    expect(outline(items)).toEqual([
      ['bakery', ['bread', 'rolls']],
      ['dairy', ['yoghurt', 'butter', 'milk']],
      ['frozen', ['peas']],
    ]);
  });

  test('without a position on every zone, zones follow their first item', () => {
    const oldDairy = { id: 'dairy', name: 'Dairy' };
    const items = [
      item('peas', FROZEN),
      item('yoghurt', oldDairy),
      item('bread', BAKERY),
      item('milk', oldDairy),
    ];

    expect(outline(items)).toEqual([
      ['frozen', ['peas']],
      ['dairy', ['yoghurt', 'milk']],
      ['bakery', ['bread']],
    ]);
  });

  test('zones with the same name stay separate', () => {
    const otherDairy = { id: 'dairy-2', name: 'Dairy', position: 1 };

    expect(outline([item('milk', DAIRY), item('cheese', otherDairy)])).toEqual([
      ['dairy-2', ['cheese']],
      ['dairy', ['milk']],
    ]);
  });

  test('an empty list has no groups', () => {
    expect(groupByZone([])).toEqual([]);
  });
});
