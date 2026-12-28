import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { TextField } from '@/components/text-field';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { type ListItem, QUANTITY_MAX_LENGTH } from '@/lib/list-items';
import type { RequestResult } from '@/lib/request';

const QUANTITY_MESSAGES = {
  offline: 'Changing the quantity needs a connection.',
  error: "Couldn't change the quantity. Try again.",
} as const;

const REMOVE_MESSAGES = {
  offline: 'Removing needs a connection.',
  error: "Couldn't remove the product. Try again.",
} as const;

export type ListItemsViewProps = {
  items: ListItem[];
  /** Saves a typed quantity (blank clears it); resolves once `items` are up to date. */
  onSetQuantity: (item: ListItem, quantity: string) => Promise<RequestResult<string | null>>;
  /** Asks and removes the item; resolves once `items` are up to date, with `null` when cancelled. */
  onRemove: (item: ListItem) => Promise<RequestResult<void> | null>;
  /** Starts with this row in edit mode; only for the kitchen sink. */
  initialEditingId?: string;
  /** Starts with an error on one row; only for the kitchen sink. */
  initialError?: { itemId: string; message: string };
};

/** The products on a list, in the order given; the data comes from props so every state can be shown. */
export function ListItemsView({
  items,
  onSetQuantity,
  onRemove,
  initialEditingId,
  initialError,
}: ListItemsViewProps) {
  const [editingId, setEditingId] = useState<string | null>(initialEditingId ?? null);

  if (items.length === 0) {
    return <ThemedText themeColor="textSecondary">No products yet</ThemedText>;
  }

  return (
    <View style={styles.items}>
      {items.map((item) => (
        <ItemRow
          key={item.id}
          item={item}
          editing={item.id === editingId}
          onEdit={() => setEditingId(item.id)}
          // Another row may have been opened while this one was saving; that one stays open.
          onClose={() => setEditingId((current) => (current === item.id ? null : current))}
          onSetQuantity={onSetQuantity}
          onRemove={onRemove}
          initialError={initialError?.itemId === item.id ? initialError.message : null}
        />
      ))}
    </View>
  );
}

type ItemRowProps = Pick<ListItemsViewProps, 'onSetQuantity' | 'onRemove'> & {
  item: ListItem;
  editing: boolean;
  onEdit: () => void;
  onClose: () => void;
  initialError: string | null;
};

function ItemRow({
  item,
  editing,
  onEdit,
  onClose,
  onSetQuantity,
  onRemove,
  initialError,
}: ItemRowProps) {
  const [quantity, setQuantity] = useState(item.quantity ?? '');
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState(initialError);

  const quantityLabel = `Quantity for ${item.product.name}`;

  function handleEdit() {
    setQuantity(item.quantity ?? '');
    setError(null);
    onEdit();
  }

  function handleCancel() {
    setError(null);
    onClose();
  }

  async function handleSave() {
    if (saving) {
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const result = await onSetQuantity(item, quantity);
      if (result.ok) {
        onClose();
      } else {
        setError(QUANTITY_MESSAGES[result.reason]);
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleRemove() {
    if (saving || removing) {
      return;
    }
    setRemoving(true);
    setError(null);
    try {
      const result = await onRemove(item);
      if (result && !result.ok) {
        setError(REMOVE_MESSAGES[result.reason]);
      }
    } finally {
      setRemoving(false);
    }
  }

  return (
    <Card style={styles.row}>
      <View style={styles.names}>
        <ThemedText type="smallBold">{item.product.name}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {item.zone.name}
        </ThemedText>
      </View>
      {editing ? (
        <>
          <TextField
            label={quantityLabel}
            value={quantity}
            onChangeText={setQuantity}
            maxLength={QUANTITY_MAX_LENGTH}
            editable={!saving}
            onSubmitEditing={handleSave}
          />
          <View style={styles.actions}>
            <View style={styles.action}>
              <Button title="Save" onPress={handleSave} loading={saving} />
            </View>
            <View style={styles.action}>
              <Button title="Cancel" onPress={handleCancel} disabled={saving} variant="secondary" />
            </View>
          </View>
        </>
      ) : (
        <View style={styles.actions}>
          <View style={styles.action}>
            <Button
              title={item.quantity ?? 'Add quantity'}
              accessibilityLabel={quantityLabel}
              accessibilityValue={item.quantity ?? undefined}
              onPress={handleEdit}
              disabled={saving || removing}
              variant="secondary"
            />
          </View>
          <View style={styles.action}>
            <Button
              title="Remove"
              accessibilityLabel={`Remove ${item.product.name}`}
              onPress={handleRemove}
              disabled={saving}
              loading={removing}
              variant="secondary"
            />
          </View>
        </View>
      )}
      {error ? (
        <ThemedText
          type="small"
          accessibilityRole="alert"
          accessibilityLiveRegion="assertive"
          themeColor="error">
          {error}
        </ThemedText>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  items: {
    gap: Spacing.two,
  },
  row: {
    gap: Spacing.two,
  },
  names: {
    gap: Spacing.half,
  },
  actions: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  action: {
    flex: 1,
  },
});
