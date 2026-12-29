import { render, screen, userEvent } from '@testing-library/react-native';
import { useState } from 'react';
import { Platform } from 'react-native';

import { ListItemsView } from '@/components/list-items-view';
import type { ListItem } from '@/lib/list-items';
import type { Mark } from '@/lib/waiting-marks';

jest.mock('@/lib/supabase', () => ({ getSupabase: jest.fn() }));

// Jest resolves the native files, so the web one is named here.
jest.mock('@/components/swipe-to-mark', () =>
  jest.requireActual<typeof import('@/components/swipe-to-mark.web')>(
    '@/components/swipe-to-mark.web'
  )
);

const MILK: ListItem = {
  id: 'item-1',
  quantity: '2',
  product: { id: 'product-1', name: 'Milk' },
  zone: { id: 'zone-1', name: 'Dairy' },
  mark: null,
  markedAt: null,
};

const onMark = jest.fn<void, [Mark]>();

function List() {
  const [mark, setMark] = useState<Mark>(null);
  return (
    <ListItemsView
      items={[{ ...MILK, mark }]}
      onMark={(_item, next) => {
        onMark(next);
        setMark(next);
      }}
      zones={[]}
      onSetQuantity={async () => ({ ok: true, data: null })}
      onChangeZone={async () => ({ ok: false, reason: 'error' })}
      onRemove={async () => null}
    />
  );
}

function markButton(name: 'Bought' | 'Unavailable') {
  return screen.getByRole('button', { name: `${name}: Milk` });
}

function expectPressed(bought: boolean, unavailable: boolean) {
  expect(markButton('Bought')).toHaveProp('aria-pressed', bought);
  expect(markButton('Unavailable')).toHaveProp('aria-pressed', unavailable);
}

let platform: { restore: () => void };

beforeEach(() => {
  onMark.mockReset();
  platform = jest.replaceProperty(Platform, 'OS', 'web' as typeof Platform.OS);
});

afterEach(() => {
  platform.restore();
});

describe('<ListItemsView /> on web', () => {
  test('buttons set and switch the mark, and pressing the active one clears it', async () => {
    await render(<List />);
    const user = userEvent.setup();
    expectPressed(false, false);

    await user.press(markButton('Bought'));
    expectPressed(true, false);

    await user.press(markButton('Unavailable'));
    expectPressed(false, true);

    await user.press(markButton('Unavailable'));
    expectPressed(false, false);

    expect(onMark.mock.calls).toEqual([['bought'], ['unavailable'], [null]]);
  });

  test('the zone name is shown once, as a heading', async () => {
    await render(<List />);

    expect(screen.getAllByText('Dairy')).toHaveLength(1);
    expect(screen.getByRole('header', { name: 'Dairy' })).toBeOnTheScreen();
  });

  test.each(['Quantity for Milk', 'Change zone for Milk'])(
    'the buttons are off after pressing %j',
    async (name) => {
      await render(<List />);
      const user = userEvent.setup();

      await user.press(screen.getByRole('button', { name }));

      expect(markButton('Bought')).toBeDisabled();
      expect(markButton('Unavailable')).toBeDisabled();
    }
  );
});
