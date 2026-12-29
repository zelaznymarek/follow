import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Opacity, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { Product } from '@/lib/products';
import type { Zone } from '@/lib/store';

const ON_LIST = 'On this list';

export type ProductSuggestionsProps = {
  /** The products to offer, in the order shown. */
  products: Product[];
  zones: Zone[];
  /** Products already on the list: shown, so they do not look forgotten, but not pickable. */
  listedProductIds: string[];
  onPick: (product: Product) => void;
  disabled?: boolean;
};

/** Remembered products that match a typed name, each with the zone it would be added to. */
export function ProductSuggestions({
  products,
  zones,
  listedProductIds,
  onPick,
  disabled = false,
}: ProductSuggestionsProps) {
  const theme = useTheme();

  if (products.length === 0) {
    return null;
  }

  return (
    <View style={styles.suggestions}>
      {products.map((product) => {
        const listed = listedProductIds.includes(product.id);
        const detail = listed ? ON_LIST : zones.find((zone) => zone.id === product.zoneId)?.name;
        return (
          <Pressable
            key={product.id}
            accessibilityRole="button"
            accessibilityLabel={[product.name, detail].filter(Boolean).join(', ')}
            disabled={disabled || listed}
            onPress={() => onPick(product)}
            style={({ pressed }) => [
              styles.suggestion,
              { backgroundColor: theme.backgroundElement },
              pressed && styles.pressed,
              (disabled || listed) && styles.disabled,
            ]}>
            <ThemedText type="smallBold" style={styles.name}>
              {product.name}
            </ThemedText>
            {detail ? (
              <ThemedText type="small" themeColor="textSecondary" style={styles.detail}>
                {detail}
              </ThemedText>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  suggestions: {
    gap: Spacing.one,
  },
  suggestion: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    minHeight: 44,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Radius.control,
  },
  name: {
    flex: 1,
  },
  detail: {
    flexShrink: 1,
    maxWidth: '50%',
    textAlign: 'right',
  },
  pressed: {
    opacity: Opacity.pressed,
  },
  disabled: {
    opacity: Opacity.disabled,
  },
});
