import { type ReactNode, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import ReanimatedSwipeable, {
  SwipeDirection,
  type SwipeableMethods,
} from 'react-native-gesture-handler/ReanimatedSwipeable';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { MARK_LABELS, markAfterSwipe } from '@/lib/mark-steps';
import type { Mark } from '@/lib/waiting-marks';

/**
 * How far the finger moves sideways before the row follows it. The library's 10 is so short that a
 * slightly slanted scroll moves the row; much more than 20 and the list scrolls away under a real swipe.
 */
const SWIPE_START = 20;

/**
 * How far the row is pulled before letting go marks it. The library adds some distance for speed, so
 * with its default, half the label, a quick flick was enough.
 */
const SWIPE_TO_MARK = 80;

export type SwipeToMarkProps = {
  mark: Mark;
  enabled: boolean;
  /** Called once per swipe that changes the mark, with the new mark. */
  onMark: (mark: Mark) => void;
  children: ReactNode;
};

/** A row that is marked by swiping it: right towards bought, left towards unavailable. */
export function SwipeToMark({ mark, enabled, onMark, children }: SwipeToMarkProps) {
  const swipeable = useRef<SwipeableMethods>(null);
  const opening = useRef(false);
  // The mark a swipe started from, while the row closes: the revealed label must not change to the
  // next step's name under the closing row.
  const [closingFrom, setClosingFrom] = useState<{ mark: Mark } | null>(null);
  const labelledMark = closingFrom ? closingFrom.mark : mark;

  // Called with the direction of the finger, once the row is released far enough to open.
  function handleWillOpen(direction: SwipeDirection) {
    if (opening.current) {
      return;
    }
    opening.current = true;
    swipeable.current?.close();

    // `mark` can have changed since the swipe started, so the step is taken from the current one.
    const next = markAfterSwipe(mark, direction === SwipeDirection.RIGHT ? 'right' : 'left');
    if (enabled && next !== mark) {
      setClosingFrom({ mark });
      onMark(next);
    }
  }

  function renderResult(direction: 'left' | 'right') {
    const result = markAfterSwipe(labelledMark, direction);
    // Without content the side has no width, so the row does not move that way.
    return result === labelledMark ? null : <SwipeResult mark={result} />;
  }

  return (
    <ReanimatedSwipeable
      ref={swipeable}
      enabled={enabled}
      dragOffsetFromLeft={SWIPE_START}
      dragOffsetFromRight={-SWIPE_START}
      leftThreshold={SWIPE_TO_MARK}
      rightThreshold={SWIPE_TO_MARK}
      overshootLeft={false}
      overshootRight={false}
      // A swipe to the right uncovers the left side, and the other way round.
      renderLeftActions={() => renderResult('right')}
      renderRightActions={() => renderResult('left')}
      onSwipeableWillOpen={handleWillOpen}
      onSwipeableWillClose={() => {
        opening.current = false;
      }}
      // A new swipe can catch the row before it has closed; its labels name the current steps again.
      onSwipeableOpenStartDrag={() => setClosingFrom(null)}
      onSwipeableClose={() => setClosingFrom(null)}>
      {children}
    </ReanimatedSwipeable>
  );
}

/** Names what the swipe does. Hidden from screen readers, as it always lies under the row. */
function SwipeResult({ mark }: { mark: Mark }) {
  return (
    <View aria-hidden style={styles.result}>
      <ThemedText
        type="smallBold"
        themeColor={mark === 'bought' ? 'bought' : mark === 'unavailable' ? 'error' : 'text'}>
        {mark ? MARK_LABELS[mark] : 'Clear'}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  result: {
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
  },
});
