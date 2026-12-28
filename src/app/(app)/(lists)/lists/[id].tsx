import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';

import { AddProductForm } from '@/components/add-product-form';
import { Button } from '@/components/button';
import { ListItemsView } from '@/components/list-items-view';
import { NoStorePrompt } from '@/components/no-store-prompt';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';
import { useListItems } from '@/hooks/use-list-items';
import { useStore } from '@/hooks/use-store';
import { useTheme } from '@/hooks/use-theme';
import { confirmDelete } from '@/lib/confirm-delete';
import { addListItem, type ListItem, removeListItem, setItemQuantity } from '@/lib/list-items';
import { listTitle } from '@/lib/list-title';
import type { Product } from '@/lib/products';
import { deleteList, fetchList, type ShoppingList } from '@/lib/shopping-lists';

type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; list: ShoppingList }
  | { status: 'missing' | 'offline' | 'error' };

const MESSAGES = {
  missing: 'This list no longer exists.',
  offline: "You're offline — this list will load when you're back online.",
  error: "Couldn't load this list.",
  storeOffline: "You're offline — your store will load when you're back online.",
  storeError: "Couldn't load your store.",
  deleteOffline: 'Deleting needs a connection.',
  deleteError: "Couldn't delete the list. Try again.",
} as const;

const CONFIRM = { title: 'Delete this list?', message: "This can't be undone." } as const;

/** Loads one list; `retry` loads it again. */
function useList(id: string) {
  const [load, setLoad] = useState<LoadState>({ status: 'loading' });
  const latestRequest = useRef(0);

  // The effect below re-runs whenever this callback changes, so it must be stable (once per id, not
  // on every render). This is correctness, not a performance memo (the React Compiler does not run
  // under Jest).
  const fetchCurrent = useCallback(async () => {
    latestRequest.current += 1;
    const request = latestRequest.current;
    setLoad({ status: 'loading' });
    const result = await fetchList(id);
    if (request !== latestRequest.current) {
      return; // A newer load started meanwhile; its result wins.
    }
    if (!result.ok) {
      setLoad({ status: result.reason });
    } else if (result.data) {
      setLoad({ status: 'ready', list: result.data });
    } else {
      setLoad({ status: 'missing' });
    }
  }, [id]);

  useEffect(() => {
    fetchCurrent();
  }, [fetchCurrent]);

  return { load, retry: fetchCurrent };
}

export default function ListScreen() {
  const { id } = useLocalSearchParams<'/lists/[id]'>();
  // Keyed by list, so another list never starts with this one's items.
  return <ListDetails key={id} id={id} />;
}

function ListDetails({ id }: { id: string }) {
  const theme = useTheme();
  const { load, retry } = useList(id);
  const {
    state: itemsState,
    items,
    products,
    reload: reloadItems,
    refresh: refreshItems,
  } = useListItems(id);
  const { state: storeState, store, reload: reloadStore, refresh: refreshStore } = useStore();
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function handleDelete() {
    if (deleting || !(await confirmDelete(CONFIRM))) {
      return;
    }
    setDeleting(true);
    setDeleteError(null);
    try {
      const result = await deleteList(id);
      if (result.ok) {
        if (router.canGoBack()) {
          router.back();
        } else {
          // Opened directly (e.g. a reloaded web page): there is no My lists screen underneath.
          router.replace('/');
        }
        return;
      }
      setDeleteError(result.reason === 'offline' ? MESSAGES.deleteOffline : MESSAGES.deleteError);
    } finally {
      setDeleting(false);
    }
  }

  function handleRetry() {
    if (load.status !== 'ready') {
      retry();
    }
    if (itemsState !== 'ready') {
      reloadItems();
    }
    if (storeState === 'offline' || storeState === 'error') {
      reloadStore();
    }
  }

  function handleAdded() {
    refreshItems();
    refreshStore();
  }

  async function handleSetQuantity(item: ListItem, quantity: string) {
    const result = await setItemQuantity(item.id, quantity);
    if (result.ok || result.reason !== 'offline') {
      // Also after an error: the item may have been changed or removed on another device.
      await refreshItems();
    }
    return result;
  }

  async function handleRemove(item: ListItem) {
    const confirmed = await confirmDelete({
      title: `Remove ${item.product.name} from this list?`,
      message: 'You can add it again later.',
      confirmLabel: 'Remove',
    });
    if (!confirmed) {
      return null;
    }
    const result = await removeListItem(item.id);
    if (result.ok || result.reason !== 'offline') {
      await refreshItems();
    }
    return result;
  }

  /** The add form, or what stands in for it while there is no store to take zones from. */
  function renderAddProduct(knownProducts: Product[]) {
    if (store) {
      return (
        <AddProductForm
          products={knownProducts}
          zones={store.zones}
          onAdd={(input) => addListItem({ listId: id, ...input })}
          onAdded={handleAdded}
        />
      );
    }
    if (storeState === 'loading') {
      return <ActivityIndicator color={theme.text} accessibilityLabel="Loading store" />;
    }
    if (storeState === 'ready') {
      return <NoStorePrompt onGoToStore={() => router.navigate('/store')} />;
    }
    return (
      <View style={styles.reloadProblem}>
        <ThemedText accessibilityRole="alert" accessibilityLiveRegion="polite">
          {storeState === 'offline' ? MESSAGES.storeOffline : MESSAGES.storeError}
        </ThemedText>
        <Button title="Retry" onPress={reloadStore} variant="secondary" />
      </View>
    );
  }

  // The full-screen states only stand in for items that have never loaded; once they have, a failed
  // or running reload keeps them (and any typed text) on screen.
  if (
    load.status === 'loading' ||
    (load.status === 'ready' && !items && itemsState === 'loading')
  ) {
    return (
      <ThemedView style={styles.centered}>
        <ActivityIndicator color={theme.text} accessibilityLabel="Loading list" />
      </ThemedView>
    );
  }

  if (load.status !== 'ready' || !items || !products) {
    const problem =
      load.status === 'ready' ? (itemsState === 'offline' ? 'offline' : 'error') : load.status;
    return (
      <ThemedView style={styles.centered}>
        <View style={styles.section}>
          <ThemedText
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
            style={styles.centeredText}>
            {MESSAGES[problem]}
          </ThemedText>
          {problem === 'missing' ? null : (
            <Button title="Retry" onPress={handleRetry} variant="secondary" />
          )}
        </View>
      </ThemedView>
    );
  }

  return (
    <ThemedView style={styles.container}>
      <Stack.Screen options={{ title: listTitle(load.list) }} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.section}>
          <ThemedText type="subtitle">{listTitle(load.list)}</ThemedText>
          {itemsState === 'offline' || itemsState === 'error' ? (
            <View style={styles.reloadProblem}>
              <ThemedText accessibilityRole="alert" accessibilityLiveRegion="polite">
                {MESSAGES[itemsState]}
              </ThemedText>
              <Button title="Retry" onPress={handleRetry} variant="secondary" />
            </View>
          ) : null}
          {itemsState === 'loading' ? (
            <ActivityIndicator color={theme.text} accessibilityLabel="Loading list" />
          ) : null}
          <ListItemsView items={items} onSetQuantity={handleSetQuantity} onRemove={handleRemove} />
          {renderAddProduct(products)}

          {deleteError ? (
            <ThemedText
              accessibilityRole="alert"
              accessibilityLiveRegion="assertive"
              themeColor="error">
              {deleteError}
            </ThemedText>
          ) : null}

          <Button
            title="Delete list"
            onPress={handleDelete}
            loading={deleting}
            variant="secondary"
          />
        </View>
      </ScrollView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.four,
    paddingBottom: BottomTabInset + Spacing.four,
  },
  centeredText: {
    textAlign: 'center',
  },
  content: {
    alignItems: 'center',
    padding: Spacing.four,
    paddingBottom: BottomTabInset + Spacing.four,
  },
  section: {
    width: '100%',
    maxWidth: MaxContentWidth / 2,
    gap: Spacing.three,
  },
  reloadProblem: {
    gap: Spacing.two,
  },
});
