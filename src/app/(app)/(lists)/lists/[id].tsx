import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';

import { AddProductForm } from '@/components/add-product-form';
import { Button } from '@/components/button';
import { ListItemsView } from '@/components/list-items-view';
import { NoStorePrompt } from '@/components/no-store-prompt';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';
import { useList } from '@/hooks/use-list';
import { useListItems } from '@/hooks/use-list-items';
import { useSession } from '@/hooks/use-session';
import { useStore } from '@/hooks/use-store';
import { useTheme } from '@/hooks/use-theme';
import { confirmDelete } from '@/lib/confirm-delete';
import {
  addListItem,
  type ListItem,
  removeListItem,
  setItemQuantity,
  type ZoneChoice,
} from '@/lib/list-items';
import { listTitle } from '@/lib/list-title';
import { setProductZone } from '@/lib/products';
import { removeSavedList } from '@/lib/saved-lists';
import { confirmSession } from '@/lib/session-check';
import { deleteList } from '@/lib/shopping-lists';
import { type Mark, setWaitingMark } from '@/lib/waiting-marks';

const MESSAGES = {
  missing: 'This list no longer exists.',
  offline: "This list hasn't been opened on this phone yet. Connect to load it.",
  error: "Couldn't load this list.",
  savedOffline: "You're offline. Showing the list saved on this phone.",
  savedError: "Couldn't refresh this list. Showing the copy saved on this phone.",
  storeOffline: "You're offline — your store will load when you're back online.",
  storeError: "Couldn't load your store.",
  deleteOffline: 'Deleting needs a connection.',
  deleteError: "Couldn't delete the list. Try again.",
} as const;

const CONFIRM = { title: 'Delete this list?', message: "This can't be undone." } as const;

export default function ListScreen() {
  const { id } = useLocalSearchParams<'/lists/[id]'>();
  const { userId } = useSession();
  // Keyed by user and list, so another account or list never starts with this one's items.
  return <ListDetails key={`${userId}:${id}`} userId={userId} id={id} />;
}

function ListDetails({ userId, id }: { userId: string | null; id: string }) {
  const theme = useTheme();
  const { state: listState, list, reload: reloadList, refresh: refreshList } = useList(userId, id);
  const {
    state: itemsState,
    items,
    products,
    reload: reloadItems,
    refresh: refreshItems,
    removeItem,
    moveProduct,
  } = useListItems(userId, id, list);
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
      const result = await confirmSession(userId, await deleteList(id));
      if (result.ok) {
        removeSavedList(userId, id);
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
    if (listState !== 'ready') {
      reloadList();
    }
    if (itemsState !== 'ready') {
      reloadItems();
    }
    if (storeState === 'offline' || storeState === 'error') {
      reloadStore();
    }
  }

  /** After a change: the items again, and the title if its last load failed, so the message goes away. */
  async function refresh() {
    await Promise.all([refreshItems(), listState === 'ready' ? null : refreshList()]);
  }

  /** After a change that can also touch the products or zones; does not wait for the answers. */
  function refreshAll() {
    refresh();
    refreshStore();
  }

  /** Shown at once and sent later: `useListItems` and the mark sender both follow the waiting marks. */
  function handleMark(item: ListItem, mark: Mark) {
    setWaitingMark(userId, { itemId: item.id, listId: id, mark }, item.markedAt);
  }

  async function handleSetQuantity(item: ListItem, quantity: string) {
    const result = await setItemQuantity(item.id, quantity);
    if (result.ok || result.reason !== 'offline') {
      // Also after an error: the item may have been changed or removed on another device.
      await refresh();
    }
    return result;
  }

  async function handleChangeZone(item: ListItem, zone: NonNullable<ZoneChoice>) {
    const result = await setProductZone(item.product.id, zone);
    // No `await` between these two: an older load that is still running would bring the old zone back.
    if (result.ok) {
      moveProduct(item.product.id, result.data);
    }
    if (result.ok || result.reason !== 'offline') {
      // Also after an error: the zone may have been deleted on another device.
      refreshAll();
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
    const result = await confirmSession(userId, await removeListItem(item.id));
    if (result.ok) {
      removeItem(item.id);
    }
    if (result.ok || result.reason !== 'offline') {
      await refresh();
    }
    return result;
  }

  const refreshing = listState === 'loading' || itemsState === 'loading';
  const failed = [listState, itemsState];
  const savedMessage = refreshing
    ? null
    : failed.includes('offline')
      ? MESSAGES.savedOffline
      : failed.includes('error')
        ? MESSAGES.savedError
        : null;

  /** The add form, or what stands in for it while there are no products or no store to take zones from. */
  function renderAddProduct(listed: ListItem[]) {
    if (store && products) {
      return (
        <AddProductForm
          products={products}
          zones={store.zones}
          listedProductIds={listed.map(({ product }) => product.id)}
          onAdd={(input) => addListItem({ listId: id, ...input })}
          onAdded={refreshAll}
        />
      );
    }
    if (!store && storeState === 'ready') {
      return <NoStorePrompt onGoToStore={() => router.navigate('/store')} />;
    }
    if (refreshing || savedMessage) {
      return null; // The spinner or the message above the items covers this too.
    }
    if (store || storeState === 'loading') {
      return (
        <ActivityIndicator
          color={theme.text}
          accessibilityLabel={store ? 'Loading products' : 'Loading store'}
        />
      );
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

  // The full-screen states only stand in for a list without a saved copy; once there is something to
  // show, a failed or running reload keeps it (and any typed text) on screen.
  const partState = list ? itemsState : listState;
  if (!list || !items) {
    if (partState === 'loading' || partState === 'ready') {
      return (
        <ThemedView style={styles.centered}>
          <ActivityIndicator color={theme.text} accessibilityLabel="Loading list" />
        </ThemedView>
      );
    }
    return (
      <ThemedView style={styles.centered}>
        <View style={styles.section}>
          <ThemedText
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
            style={styles.centeredText}>
            {MESSAGES[partState]}
          </ThemedText>
          {partState === 'missing' ? null : (
            <Button title="Retry" onPress={handleRetry} variant="secondary" />
          )}
        </View>
      </ThemedView>
    );
  }

  return (
    <ThemedView style={styles.container}>
      <Stack.Screen options={{ title: listTitle(list) }} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.section}>
          <ThemedText type="subtitle">{listTitle(list)}</ThemedText>
          {savedMessage ? (
            <View style={styles.reloadProblem}>
              <ThemedText accessibilityRole="alert" accessibilityLiveRegion="polite">
                {savedMessage}
              </ThemedText>
              <Button title="Retry" onPress={handleRetry} variant="secondary" />
            </View>
          ) : null}
          {refreshing ? (
            <ActivityIndicator color={theme.text} accessibilityLabel="Loading list" />
          ) : null}
          <ListItemsView
            items={items}
            zones={store?.zones ?? null}
            onMark={handleMark}
            onSetQuantity={handleSetQuantity}
            onChangeZone={handleChangeZone}
            onRemove={handleRemove}
          />
          {renderAddProduct(items)}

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
