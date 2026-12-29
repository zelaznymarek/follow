import type { Mark } from '@/lib/waiting-marks';

/** What the app calls each mark. */
export const MARK_LABELS = { bought: 'Bought', unavailable: 'Unavailable' } as const;

const STEPS: Mark[] = ['unavailable', null, 'bought'];

/** The mark one step towards bought (`right`) or unavailable (`left`); it stays the same at the ends. */
export function markAfterSwipe(current: Mark, direction: 'left' | 'right'): Mark {
  const next = STEPS.indexOf(current) + (direction === 'right' ? 1 : -1);
  return next in STEPS ? STEPS[next] : current;
}
