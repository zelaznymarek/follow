import { StyleSheet, type ViewProps } from 'react-native';

import { ThemedView } from '@/components/themed-view';
import { Radius, Spacing, type ThemeColor } from '@/constants/theme';

export type CardProps = ViewProps & {
  /** The background colour. */
  type?: ThemeColor;
};

/** The one surface for grouped content and list rows; `style` adds layout or overrides the padding. */
export function Card({ style, type = 'backgroundElement', ...rest }: CardProps) {
  return <ThemedView type={type} style={[styles.card, style]} {...rest} />;
}

const styles = StyleSheet.create({
  card: {
    padding: Spacing.three,
    borderRadius: Radius.card,
  },
});
