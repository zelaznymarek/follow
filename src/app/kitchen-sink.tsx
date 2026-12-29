import { Redirect } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';

import { AddProductForm } from '@/components/add-product-form';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Chip } from '@/components/chip';
import { ListItemsView } from '@/components/list-items-view';
import { MyListsView } from '@/components/my-lists-view';
import { NoStorePrompt } from '@/components/no-store-prompt';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import type { ShoppingListsState } from '@/hooks/use-shopping-lists';
import { useTheme } from '@/hooks/use-theme';
import type { ListItem } from '@/lib/list-items';
import type { Product } from '@/lib/products';
import type { ShoppingList } from '@/lib/shopping-lists';
import type { Zone } from '@/lib/store';

// Fixed dates keep screenshots stable; the unnamed list shows its creation date as the title.
const SAMPLE_LISTS: ShoppingList[] = [
  { id: 'sample-3', name: 'Weekend groceries', createdAt: '2026-11-20T12:00:00Z' },
  { id: 'sample-2', name: null, createdAt: '2026-11-18T12:00:00Z' },
  { id: 'sample-1', name: 'Party', createdAt: '2025-12-30T12:00:00Z' },
];

const LIST_STATES: { label: string; state: ShoppingListsState; lists: ShoppingList[] }[] = [
  { label: 'Loading', state: 'loading', lists: [] },
  { label: 'Ready', state: 'ready', lists: SAMPLE_LISTS },
  { label: 'Empty', state: 'ready', lists: [] },
  { label: 'Offline', state: 'offline', lists: [] },
  { label: 'Error', state: 'error', lists: [] },
  { label: 'Offline with saved lists', state: 'offline', lists: SAMPLE_LISTS },
  { label: 'Error with saved lists', state: 'error', lists: SAMPLE_LISTS },
  { label: 'Retrying with saved lists', state: 'loading', lists: SAMPLE_LISTS },
];

const SAMPLE_ZONES: Zone[] = [
  'Fruit and vegetables',
  'Bakery',
  'Dairy',
  'Meat and fish',
  'Frozen',
  'Household',
].map((name, index) => ({ id: `zone-${index + 1}`, name, position: index + 1 }));

const SAMPLE_PRODUCTS: Product[] = [
  { id: 'product-3', name: 'Cherry tomatoes on the vine from the local farm', zoneId: 'zone-1' },
  { id: 'product-6', name: 'Chives', zoneId: 'zone-1' },
  { id: 'product-7', name: 'Chocolate', zoneId: 'zone-6' },
  { id: 'product-8', name: 'Goat cheese', zoneId: 'zone-3' },
  { id: 'product-1', name: 'Milk', zoneId: 'zone-3' },
  { id: 'product-9', name: 'Oat milk', zoneId: 'zone-3' },
  { id: 'product-10', name: 'Orange chutney', zoneId: 'zone-6' },
];

const SAMPLE_ITEMS: ListItem[] = [
  {
    id: 'item-1',
    quantity: '2',
    product: { id: 'product-1', name: 'Milk' },
    zone: SAMPLE_ZONES[2],
    mark: null,
    markedAt: null,
  },
  {
    id: 'item-2',
    quantity: null,
    product: { id: 'product-2', name: 'Bread' },
    zone: SAMPLE_ZONES[1],
    mark: null,
    markedAt: null,
  },
  {
    id: 'item-3',
    quantity: '300g',
    product: { id: 'product-3', name: 'Cherry tomatoes on the vine from the local farm' },
    zone: SAMPLE_ZONES[0],
    mark: null,
    markedAt: null,
  },
  {
    id: 'item-5',
    quantity: null,
    product: { id: 'product-5', name: 'Yoghurt' },
    zone: SAMPLE_ZONES[2],
    mark: null,
    markedAt: null,
  },
];

/** As saved by an app version that did not load the route order: zones follow their first item. */
const OLD_SAVED_ITEMS: ListItem[] = SAMPLE_ITEMS.map((item) => ({
  ...item,
  zone: { id: item.zone.id, name: item.zone.name },
}));

/** The longest zone name the database accepts (40 characters). */
const LONG_ZONE: Zone = {
  id: 'zone-7',
  name: 'Ready meals, soups and salads by the end',
  position: 7,
};

const LONG_ZONE_ITEMS: ListItem[] = [{ ...SAMPLE_ITEMS[0], zone: LONG_ZONE }];

const MARKED_ITEMS: ListItem[] = [
  { ...SAMPLE_ITEMS[0], mark: 'bought', markedAt: '2026-11-20T12:00:00Z' },
  { ...SAMPLE_ITEMS[1], mark: 'unavailable', markedAt: '2026-11-20T12:00:00Z' },
  { ...SAMPLE_ITEMS[2], mark: 'bought', markedAt: '2026-11-20T12:00:00Z' },
  { ...SAMPLE_ITEMS[2], id: 'item-4', mark: 'unavailable', markedAt: '2026-11-20T12:00:00Z' },
];

const FORM_STATES: { label: string; name: string; zones: Zone[]; listed?: string[] }[] = [
  { label: 'Empty', name: '', zones: SAMPLE_ZONES },
  { label: 'Suggestions', name: 'mi', zones: SAMPLE_ZONES },
  {
    label: 'Suggestion already on the list',
    name: 'mi',
    zones: SAMPLE_ZONES,
    listed: ['product-1'],
  },
  { label: 'Most suggestions, long name', name: 'ch', zones: SAMPLE_ZONES },
  { label: 'Known product, another suggestion', name: 'milk', zones: SAMPLE_ZONES },
  { label: 'New product', name: 'Butter', zones: SAMPLE_ZONES },
  { label: 'New product, no zones yet', name: 'Butter', zones: [] },
];

function noop() {}

async function addNothing() {
  return { ok: true, data: 'sample' } as const;
}

async function setNoQuantity() {
  return { ok: true, data: null } as const;
}

async function removeNothing() {
  return null;
}

async function changeNoZone() {
  return { ok: true, data: SAMPLE_ZONES[0] } as const;
}

const ITEM_ACTIONS = {
  zones: SAMPLE_ZONES,
  onMark: noop,
  onSetQuantity: setNoQuantity,
  onChangeZone: changeNoZone,
  onRemove: removeNothing,
};

/**
 * Dev-only page showing every state of My lists, a list's products and the shared components. Meant for web
 * screenshots: on native the nested FlatList inside this ScrollView logs a VirtualizedList warning.
 */
export default function KitchenSinkScreen() {
  if (!__DEV__) {
    return <Redirect href="/" />;
  }
  return <KitchenSink />;
}

function KitchenSink() {
  const theme = useTheme();
  const frameStyle = [styles.frame, { borderColor: theme.backgroundSelected }];

  return (
    <ThemedView style={styles.container}>
      <ScrollView contentContainerStyle={styles.content}>
        <ThemedText type="subtitle">Kitchen sink</ThemedText>

        <ThemedText type="smallBold" themeColor="textSecondary">
          My lists
        </ThemedText>
        <View style={styles.grid}>
          {LIST_STATES.map(({ label, state, lists }) => (
            <View key={label} style={styles.column}>
              <ThemedText type="smallBold">{label}</ThemedText>
              <View style={frameStyle}>
                <MyListsView state={state} lists={lists} onRetry={noop} onNewList={noop} />
              </View>
            </View>
          ))}
        </View>

        <ThemedText type="smallBold" themeColor="textSecondary">
          List items
        </ThemedText>
        <View style={styles.grid}>
          <View style={styles.column}>
            <ThemedText type="smallBold">Several</ThemedText>
            <ListItemsView items={SAMPLE_ITEMS} {...ITEM_ACTIONS} />
          </View>
          <View style={styles.column}>
            <ThemedText type="smallBold">Saved copy without route order</ThemedText>
            <ListItemsView items={OLD_SAVED_ITEMS} {...ITEM_ACTIONS} />
          </View>
          <View style={styles.column}>
            <ThemedText type="smallBold">Long zone name</ThemedText>
            <ListItemsView items={LONG_ZONE_ITEMS} {...ITEM_ACTIONS} />
          </View>
          <View style={styles.column}>
            <ThemedText type="smallBold">Marked</ThemedText>
            <ListItemsView items={MARKED_ITEMS} {...ITEM_ACTIONS} />
          </View>
          <View style={styles.column}>
            <ThemedText type="smallBold">Marked, editing and row error</ThemedText>
            <ListItemsView
              items={MARKED_ITEMS}
              {...ITEM_ACTIONS}
              initialEditing={{ itemId: 'item-2', field: 'quantity' }}
              initialError={{ itemId: 'item-1', message: 'Removing needs a connection.' }}
            />
          </View>
          <View style={styles.column}>
            <ThemedText type="smallBold">Editing a quantity</ThemedText>
            <ListItemsView
              items={SAMPLE_ITEMS}
              {...ITEM_ACTIONS}
              initialEditing={{ itemId: 'item-3', field: 'quantity' }}
            />
          </View>
          <View style={styles.column}>
            <ThemedText type="smallBold">Changing a zone, with an error</ThemedText>
            <ListItemsView
              items={SAMPLE_ITEMS}
              {...ITEM_ACTIONS}
              initialEditing={{ itemId: 'item-1', field: 'zone' }}
              initialError={{ itemId: 'item-1', message: 'Changing the zone needs a connection.' }}
            />
          </View>
          <View style={styles.column}>
            <ThemedText type="smallBold">Changing a zone, long zone name</ThemedText>
            <ListItemsView
              items={LONG_ZONE_ITEMS}
              {...ITEM_ACTIONS}
              zones={[...SAMPLE_ZONES, LONG_ZONE]}
              initialEditing={{ itemId: 'item-1', field: 'zone' }}
            />
          </View>
          <View style={styles.column}>
            <ThemedText type="smallBold">Long quantity</ThemedText>
            <ListItemsView
              items={[{ ...SAMPLE_ITEMS[0], quantity: '2 packs of 6 x 1,5 l' }]}
              {...ITEM_ACTIONS}
            />
          </View>
          <View style={styles.column}>
            <ThemedText type="smallBold">Zones not loaded</ThemedText>
            <ListItemsView items={SAMPLE_ITEMS.slice(0, 1)} {...ITEM_ACTIONS} zones={null} />
          </View>
          <View style={styles.column}>
            <ThemedText type="smallBold">Row error</ThemedText>
            <ListItemsView
              items={SAMPLE_ITEMS}
              {...ITEM_ACTIONS}
              initialError={{ itemId: 'item-1', message: 'Removing needs a connection.' }}
            />
          </View>
          <View style={styles.column}>
            <ThemedText type="smallBold">Empty</ThemedText>
            <ListItemsView items={[]} {...ITEM_ACTIONS} />
          </View>
        </View>

        <ThemedText type="smallBold" themeColor="textSecondary">
          Add product
        </ThemedText>
        <View style={styles.grid}>
          {FORM_STATES.map(({ label, name, zones, listed = [] }) => (
            <View key={label} style={styles.column}>
              <ThemedText type="smallBold">{label}</ThemedText>
              <AddProductForm
                products={SAMPLE_PRODUCTS}
                zones={zones}
                listedProductIds={listed}
                onAdd={addNothing}
                onAdded={noop}
                initialName={name}
              />
            </View>
          ))}
          <View style={styles.column}>
            <ThemedText type="smallBold">No store</ThemedText>
            <NoStorePrompt onGoToStore={noop} />
          </View>
        </View>

        <ThemedText type="smallBold" themeColor="textSecondary">
          Chip
        </ThemedText>
        <View style={styles.grid}>
          <Chip label="Unselected" selected={false} onPress={noop} />
          <Chip label="Selected" selected onPress={noop} />
          <Chip label="Disabled" selected={false} onPress={noop} disabled />
          <Chip label="Selected, disabled" selected onPress={noop} disabled />
        </View>

        <ThemedText type="smallBold" themeColor="textSecondary">
          Button
        </ThemedText>
        <View style={styles.grid}>
          <View style={styles.buttonCell}>
            <Button title="Default" onPress={noop} />
          </View>
          <View style={styles.buttonCell}>
            <Button title="Disabled" onPress={noop} disabled />
          </View>
          <View style={styles.buttonCell}>
            <Button title="Loading" onPress={noop} loading />
          </View>
          <View style={styles.buttonCell}>
            <Button title="Secondary" onPress={noop} variant="secondary" />
          </View>
          <View style={styles.buttonCell}>
            <Button title="Disabled" onPress={noop} variant="secondary" disabled />
          </View>
          <View style={styles.buttonCell}>
            <Button title="Loading" onPress={noop} variant="secondary" loading />
          </View>
        </View>

        <ThemedText type="smallBold" themeColor="textSecondary">
          Card
        </ThemedText>
        <View style={styles.grid}>
          <View style={styles.column}>
            <Card style={styles.cardSample}>
              <ThemedText type="smallBold">Card title</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Secondary text inside a card
              </ThemedText>
            </Card>
          </View>
        </View>
      </ScrollView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    gap: Spacing.three,
    padding: Spacing.four,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.four,
  },
  column: {
    width: '100%',
    maxWidth: 360,
    gap: Spacing.two,
  },
  frame: {
    height: 560,
    borderWidth: 1,
    overflow: 'hidden',
  },
  buttonCell: {
    width: 160,
  },
  cardSample: {
    gap: Spacing.half,
  },
});
