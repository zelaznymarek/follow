import { markAfterSwipe } from '@/lib/mark-steps';

describe('markAfterSwipe', () => {
  test.each([
    ['unavailable', 'right', null],
    [null, 'right', 'bought'],
    ['bought', 'right', 'bought'],
    ['bought', 'left', null],
    [null, 'left', 'unavailable'],
    ['unavailable', 'left', 'unavailable'],
  ] as const)('%s swiped %s becomes %s', (current, direction, expected) => {
    expect(markAfterSwipe(current, direction)).toBe(expected);
  });
});
