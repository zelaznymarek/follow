import { act, render, screen, within } from '@testing-library/react-native';
import { type ReactNode, useState } from 'react';
import { Text, View } from 'react-native';
import { SwipeDirection } from 'react-native-gesture-handler/ReanimatedSwipeable';

import { SwipeToMark } from '@/components/swipe-to-mark';
import type { Mark } from '@/lib/waiting-marks';

type SwipeableProps = {
  ref: { current: { close: () => void } | null };
  enabled: boolean;
  dragOffsetFromLeft: number;
  dragOffsetFromRight: number;
  leftThreshold: number;
  rightThreshold: number;
  renderLeftActions: () => ReactNode;
  renderRightActions: () => ReactNode;
  onSwipeableWillOpen: (direction: SwipeDirection) => void;
  onSwipeableWillClose: () => void;
  onSwipeableClose: () => void;
  children: ReactNode;
};

let mockSwipeable: SwipeableProps;
const mockClose = jest.fn();

/** Shows both sides; the tests open it with the direction of the finger, as the library reports it. */
function mockRow(props: SwipeableProps) {
  mockSwipeable = props;
  props.ref.current = { close: mockClose };
  return (
    <View>
      <View testID="left">{props.renderLeftActions()}</View>
      <View testID="right">{props.renderRightActions()}</View>
      {props.children}
    </View>
  );
}

// Jest has no layout, so the real row has no width to open by.
jest.mock('react-native-gesture-handler/ReanimatedSwipeable', () => ({
  __esModule: true,
  SwipeDirection: { LEFT: 'left', RIGHT: 'right' },
  default: (props: SwipeableProps) => mockRow(props),
}));

const onMark = jest.fn<void, [Mark]>();
let setMark: (mark: Mark) => void;

/** A row that takes over each mark, as the list screen does. */
function Row({ initialMark, enabled = true }: { initialMark: Mark; enabled?: boolean }) {
  const [mark, set] = useState(initialMark);
  setMark = set;
  return (
    <SwipeToMark
      mark={mark}
      enabled={enabled}
      onMark={(next) => {
        onMark(next);
        set(next);
      }}>
      <Text>Milk</Text>
    </SwipeToMark>
  );
}

async function open(direction: SwipeDirection) {
  await act(async () => mockSwipeable.onSwipeableWillOpen(direction));
}

/** The row starts to close, then arrives. */
async function finishClosing() {
  await act(async () => mockSwipeable.onSwipeableWillClose());
  await act(async () => mockSwipeable.onSwipeableClose());
}

/** The names under the row: what a swipe to the right uncovers, and what a swipe to the left does. */
function results() {
  return ['left', 'right'].map(
    (side) =>
      within(screen.getByTestId(side)).queryByText(/./, { includeHiddenElements: true })?.props
        .children ?? null
  );
}

beforeEach(() => {
  onMark.mockReset();
  mockClose.mockReset();
});

describe('<SwipeToMark />', () => {
  test.each([
    [null, SwipeDirection.RIGHT, 'bought'],
    [null, SwipeDirection.LEFT, 'unavailable'],
    ['bought', SwipeDirection.LEFT, null],
    ['unavailable', SwipeDirection.RIGHT, null],
  ] as const)(
    '%s swiped %s calls onMark once with %s and closes',
    async (mark, direction, next) => {
      await render(<Row initialMark={mark} />);

      await open(direction);
      await finishClosing();

      expect(onMark.mock.calls).toEqual([[next]]);
      expect(mockClose).toHaveBeenCalledTimes(1);
    }
  );

  test.each([
    [null, ['Bought', 'Unavailable']],
    ['bought', [null, 'Clear']],
    ['unavailable', ['Clear', null]],
  ] as const)(
    '%s names what each swipe does, and has no side for one that does nothing',
    async (mark, names) => {
      await render(<Row initialMark={mark} />);

      expect(results()).toEqual(names);
      // They lie under the row all the time, so screen readers must not find them.
      expect(screen.queryByText(/Bought|Unavailable|Clear/)).not.toBeOnTheScreen();
    }
  );

  test('keeps the names while the row closes, then shows the next ones', async () => {
    await render(<Row initialMark={null} />);

    await open(SwipeDirection.RIGHT);
    expect(results()).toEqual(['Bought', 'Unavailable']);

    await finishClosing();
    expect(results()).toEqual([null, 'Clear']);
  });

  test('a second report before the row closes is not a second swipe', async () => {
    await render(<Row initialMark="unavailable" />);

    await open(SwipeDirection.RIGHT);
    await open(SwipeDirection.RIGHT);
    expect(onMark.mock.calls).toEqual([[null]]);

    await finishClosing();
    await open(SwipeDirection.RIGHT);
    expect(onMark.mock.calls).toEqual([[null], ['bought']]);
  });

  test('steps from the mark at the moment of opening, and an end stays an end', async () => {
    await render(<Row initialMark={null} />);

    await act(async () => setMark('bought'));
    await open(SwipeDirection.RIGHT);

    expect(onMark).not.toHaveBeenCalled();
    expect(mockClose).toHaveBeenCalledTimes(1);
  });

  // Only a device shows how a swipe feels; this keeps the library's defaults (10, and half the label)
  // from coming back, with which scrolling marked items.
  test('needs a clear sideways pull, the same both ways', async () => {
    await render(<Row initialMark={null} />);

    expect(mockSwipeable.dragOffsetFromLeft).toBeGreaterThanOrEqual(20);
    expect(mockSwipeable.dragOffsetFromRight).toBe(-mockSwipeable.dragOffsetFromLeft);
    expect(mockSwipeable.leftThreshold).toBeGreaterThanOrEqual(80);
    expect(mockSwipeable.rightThreshold).toBe(mockSwipeable.leftThreshold);
  });

  test('passes on that marking is off', async () => {
    await render(<Row initialMark={null} enabled={false} />);

    expect(mockSwipeable.enabled).toBe(false);
    await open(SwipeDirection.RIGHT);
    expect(onMark).not.toHaveBeenCalled();
  });
});
