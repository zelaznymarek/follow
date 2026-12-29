import type { SwipeToMarkProps } from '@/components/swipe-to-mark';

/** Web has no swipes: the row offers buttons instead. */
export function SwipeToMark({ children }: SwipeToMarkProps) {
  return children;
}
