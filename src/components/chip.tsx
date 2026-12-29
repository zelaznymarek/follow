import { Pressable, StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Opacity, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export type ChipProps = {
  label: string;
  selected: boolean;
  onPress: () => void;
  disabled?: boolean;
  /** Set inside a `Card`, whose background is the usual fill of an unselected chip. */
  onCard?: boolean;
};

/** One choice among several; put the chips of one question in a `radiogroup` view. */
export function Chip({ label, selected, onPress, disabled = false, onCard = false }: ChipProps) {
  const theme = useTheme();
  const unselectedFill = onCard ? 'backgroundSelected' : 'backgroundElement';

  return (
    <Pressable
      accessibilityRole="radio"
      // Not accessibilityState: react-native-web ignores it, so web would never announce the choice.
      aria-checked={selected}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        { backgroundColor: theme[selected ? 'primary' : unselectedFill] },
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}>
      <ThemedText type="smallBold" themeColor={selected ? 'onPrimary' : 'text'}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    justifyContent: 'center',
    maxWidth: '100%',
    minHeight: 44,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Radius.control,
  },
  pressed: {
    opacity: Opacity.pressed,
  },
  disabled: {
    opacity: Opacity.disabled,
  },
});
