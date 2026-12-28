import { StyleSheet, View } from 'react-native';

import { Card } from '@/components/card';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import type { ListItem } from '@/lib/list-items';

export type ListItemsViewProps = {
  items: ListItem[];
};

/** The products on a list, in the order given; the data comes from props so every state can be shown. */
export function ListItemsView({ items }: ListItemsViewProps) {
  if (items.length === 0) {
    return <ThemedText themeColor="textSecondary">No products yet</ThemedText>;
  }

  return (
    <View style={styles.items}>
      {items.map((item) => (
        <ItemRow key={item.id} item={item} />
      ))}
    </View>
  );
}

function ItemRow({ item }: { item: ListItem }) {
  return (
    <Card style={styles.row}>
      <View style={styles.names}>
        <ThemedText type="smallBold">{item.product.name}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {item.zone.name}
        </ThemedText>
      </View>
      {item.quantity ? <ThemedText type="small">{item.quantity}</ThemedText> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  items: {
    gap: Spacing.two,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  names: {
    flex: 1,
    gap: Spacing.half,
  },
});
