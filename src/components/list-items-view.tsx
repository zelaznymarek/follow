import { useState } from 'react';
import { type AccessibilityActionEvent, Platform, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { SwipeToMark } from '@/components/swipe-to-mark';
import { TextField } from '@/components/text-field';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { type ListItem, QUANTITY_MAX_LENGTH } from '@/lib/list-items';
import { MARK_LABELS } from '@/lib/mark-steps';
import type { RequestResult } from '@/lib/request';
import type { Mark } from '@/lib/waiting-marks';
import { groupByZone } from '@/lib/zone-groups';

const QUANTITY_MESSAGES = {
  offline: 'Changing the quantity needs a connection.',
  error: "Couldn't change the quantity. Try again.",
} as const;

const REMOVE_MESSAGES = {
  offline: 'Removing needs a connection.',
  error: "Couldn't remove the product. Try again.",
} as const;

const MARK_STYLES = {
  bought: { text: 'bought', background: 'boughtBackground' },
  unavailable: { text: 'error', background: 'unavailableBackground' },
} as const;

/** What screen readers offer on a phone in place of swiping. */
const MARK_ACTIONS: { name: string; label: string; mark: Mark }[] = [
  { name: 'bought', label: 'Mark bought', mark: 'bought' },
  { name: 'unavailable', label: 'Mark unavailable', mark: 'unavailable' },
  { name: 'clear', label: 'Clear mark', mark: null },
];

export type ListItemsViewProps = {
  items: ListItem[];
  /** Marks the item, or clears its mark with `null`. */
  onMark: (item: ListItem, mark: Mark) => void;
  /** Saves a typed quantity (blank clears it); resolves once `items` are up to date. */
  onSetQuantity: (item: ListItem, quantity: string) => Promise<RequestResult<string | null>>;
  /** Asks and removes the item; resolves once `items` are up to date, with `null` when cancelled. */
  onRemove: (item: ListItem) => Promise<RequestResult<void> | null>;
  /** Starts with this row in edit mode; only for the kitchen sink. */
  initialEditingId?: string;
  /** Starts with an error on one row; only for the kitchen sink. */
  initialError?: { itemId: string; message: string };
};

/**
 * The products on a list under their zones, in route order; the data comes from props so every state can
 * be shown.
 */
export function ListItemsView({
  items,
  onMark,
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
    <View style={styles.zones}>
      {groupByZone(items).map(({ zone, items: zoneItems }) => (
        <View key={zone.id} style={styles.zone}>
          <ThemedText accessibilityRole="header">{zone.name}</ThemedText>
          {zoneItems.map((item) => (
            <ItemRow
              key={item.id}
              item={item}
              editing={item.id === editingId}
              onEdit={() => setEditingId(item.id)}
              // Another row may have been opened while this one was saving; that one stays open.
              onClose={() => setEditingId((current) => (current === item.id ? null : current))}
              onMark={onMark}
              onSetQuantity={onSetQuantity}
              onRemove={onRemove}
              initialError={initialError?.itemId === item.id ? initialError.message : null}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

type ItemRowProps = Pick<ListItemsViewProps, 'onMark' | 'onSetQuantity' | 'onRemove'> & {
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
  onMark,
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

  const canMark = !editing && !removing;
  const markLabel = item.mark && MARK_LABELS[item.mark];

  function handleMark(mark: Mark) {
    onMark(item, mark);
  }

  function handleAccessibilityAction({ nativeEvent }: AccessibilityActionEvent) {
    const action = MARK_ACTIONS.find(({ name }) => name === nativeEvent.actionName);
    if (canMark && action) {
      handleMark(action.mark);
    }
  }

  const names = (
    <>
      <ThemedText type="smallBold">{item.product.name}</ThemedText>
      {item.mark ? (
        <ThemedText type="smallBold" themeColor={MARK_STYLES[item.mark].text}>
          {markLabel}
        </ThemedText>
      ) : null}
    </>
  );

  const row = (
    <Card
      type={item.mark ? MARK_STYLES[item.mark].background : 'backgroundElement'}
      style={styles.row}>
      {Platform.OS === 'web' ? (
        <>
          <View style={styles.names}>{names}</View>
          <View style={styles.actions}>
            {(['bought', 'unavailable'] as const).map((mark) => {
              const active = item.mark === mark;
              return (
                <View key={mark} style={styles.action}>
                  <Button
                    title={MARK_LABELS[mark]}
                    accessibilityLabel={`${MARK_LABELS[mark]}: ${item.product.name}`}
                    onPress={() => handleMark(active ? null : mark)}
                    disabled={!canMark}
                    toggled={active}
                    variant={active ? 'primary' : 'secondary'}
                  />
                </View>
              );
            })}
          </View>
        </>
      ) : (
        <View
          accessible
          // The zone is only in the heading on screen; read out here for those who move row by row.
          accessibilityLabel={[item.product.name, item.zone.name, markLabel]
            .filter(Boolean)
            .join(', ')}
          accessibilityActions={
            canMark
              ? MARK_ACTIONS.filter(({ mark }) => mark !== item.mark).map(({ name, label }) => ({
                  name,
                  label,
                }))
              : []
          }
          onAccessibilityAction={handleAccessibilityAction}
          style={styles.names}>
          {names}
        </View>
      )}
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

  return (
    <SwipeToMark mark={item.mark} enabled={canMark} onMark={handleMark}>
      {row}
    </SwipeToMark>
  );
}

const styles = StyleSheet.create({
  zones: {
    gap: Spacing.four,
  },
  zone: {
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
