import { ActivityIndicator, Pressable, StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Opacity, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export type ButtonProps = {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  /** Shows a spinner and blocks presses while a request is in flight. */
  loading?: boolean;
  /** The accessible name when the title alone is not enough (e.g. an arrow); defaults to the title. */
  accessibilityLabel?: string;
  /** The current value read after the name, when `accessibilityLabel` replaces a title that shows it. */
  accessibilityValue?: string;
  /** `primary` (accent) for the main action of a screen area; `secondary` (neutral) for helper actions. */
  variant?: 'primary' | 'secondary';
  /** Less side padding, for several buttons next to each other on a phone. */
  compact?: boolean;
  /** Web only: makes this a toggle button and says whether it is on. */
  toggled?: boolean;
};

export function Button({
  title,
  onPress,
  disabled = false,
  loading = false,
  accessibilityLabel,
  accessibilityValue,
  variant = 'primary',
  compact = false,
  toggled,
}: ButtonProps) {
  const theme = useTheme();
  const inactive = disabled || loading;
  const fill = variant === 'primary' ? 'primary' : 'backgroundSelected';
  const content = variant === 'primary' ? 'onPrimary' : 'text';

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={accessibilityValue ? { text: accessibilityValue } : undefined}
      accessibilityState={{ busy: loading }}
      // React Native has no such state; react-native-web passes it on.
      aria-pressed={toggled}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: theme[fill] },
        compact && styles.compact,
        pressed && styles.pressed,
        inactive && styles.inactive,
      ]}>
      {loading ? <ActivityIndicator size="small" color={theme[content]} /> : null}
      <ThemedText type="smallBold" themeColor={content}>
        {title}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'stretch',
    gap: Spacing.two,
    minHeight: 44,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
    borderRadius: Radius.control,
  },
  compact: {
    paddingHorizontal: Spacing.two,
  },
  pressed: {
    opacity: Opacity.pressed,
  },
  inactive: {
    opacity: Opacity.disabled,
  },
});
