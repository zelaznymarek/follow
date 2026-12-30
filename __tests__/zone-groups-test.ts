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

  // After a product moved, its item has the zone as it is now, while the others keep it as last loaded.
  test('different zones at the same position stay separate', () => {
    const dairy = { ...DAIRY, position: 1 };
    const bakery = { ...BAKERY, position: 1 };

    expect(outline([item('milk', dairy), item('bread', bakery), item('butter', dairy)])).toEqual([
      ['dairy', ['milk', 'butter']],
      ['bakery', ['bread']],
    ]);
  });

  test('a zone loaded before and after it was renamed and moved is one group', () => {
    const before = { id: 'dairy', name: 'Dairy', position: 3 };
    const peasZone = { ...FROZEN, position: 2 };
    const after = { id: 'dairy', name: 'Chilled', position: 1 };

    expect(outline([item('milk', before), item('peas', peasZone), item('butter', after)])).toEqual([
      ['frozen', ['peas']],
      ['dairy', ['milk', 'butter']],
    ]);
  });

  test('an empty list has no groups', () => {
    expect(groupByZone([])).toEqual([]);
  });
});
