import { useState } from 'react';
import { type AccessibilityActionEvent, Platform, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { SwipeToMark } from '@/components/swipe-to-mark';
import { TextField } from '@/components/text-field';
import { ThemedText } from '@/components/themed-text';
import {
  EMPTY_ZONE_DRAFT,
  NO_ZONE_MESSAGE,
  type ZoneDraft,
  ZonePicker,
  zoneChoice,
} from '@/components/zone-picker';
import { Spacing } from '@/constants/theme';
import { type ListItem, QUANTITY_MAX_LENGTH, type ZoneChoice } from '@/lib/list-items';
import { MARK_LABELS } from '@/lib/mark-steps';
import type { RequestResult } from '@/lib/request';
import type { Zone } from '@/lib/store';
import type { Mark } from '@/lib/waiting-marks';
import { groupByZone } from '@/lib/zone-groups';

const QUANTITY_MESSAGES = {
  offline: 'Changing the quantity needs a connection.',
  error: "Couldn't change the quantity. Try again.",
} as const;

const ZONE_MESSAGES = {
  offline: 'Changing the zone needs a connection.',
  error: "Couldn't change the zone. Try again.",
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

/** What is being edited in a row. */
type EditedField = 'quantity' | 'zone';

export type ListItemsViewProps = {
  items: ListItem[];
  /** The store's zones in route order; `null` until they are loaded. */
  zones: Zone[] | null;
  /** Marks the item, or clears its mark with `null`. */
  onMark: (item: ListItem, mark: Mark) => void;
  /** Saves a typed quantity (blank clears it); resolves once `items` are up to date. */
  onSetQuantity: (item: ListItem, quantity: string) => Promise<RequestResult<string | null>>;
  /**
   * Moves the item's product to another zone. Resolves as soon as `items` show the new zone, without
   * waiting for a reload: the row is mounted anew under its new heading, and its picker must be closed
   * by then.
   */
  onChangeZone: (item: ListItem, zone: NonNullable<ZoneChoice>) => Promise<RequestResult<Zone>>;
  /** Asks and removes the item; resolves once `items` are up to date, with `null` when cancelled. */
  onRemove: (item: ListItem) => Promise<RequestResult<void> | null>;
  /** Starts with this row in edit mode; only for the kitchen sink. */
  initialEditing?: { itemId: string; field: EditedField };
  /** Starts with an error on one row; only for the kitchen sink. */
  initialError?: { itemId: string; message: string };
};

/**
 * The products on a list under their zones, in route order; the data comes from props so every state can
 * be shown.
 */
export function ListItemsView({
  items,
  zones,
  onMark,
  onSetQuantity,
  onChangeZone,
  onRemove,
  initialEditing,
  initialError,
}: ListItemsViewProps) {
  const [editing, setEditing] = useState(initialEditing ?? null);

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
              zones={zones}
              editing={editing?.itemId === item.id ? editing.field : null}
              onEdit={(field) => setEditing({ itemId: item.id, field })}
              // Another row may have been opened while this one was saving; that one stays open.
              onClose={() =>
                setEditing((current) => (current?.itemId === item.id ? null : current))
              }
              onMark={onMark}
              onSetQuantity={onSetQuantity}
              onChangeZone={onChangeZone}
              onRemove={onRemove}
              initialError={initialError?.itemId === item.id ? initialError.message : null}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

type ItemRowProps = Pick<
  ListItemsViewProps,
  'zones' | 'onMark' | 'onSetQuantity' | 'onChangeZone' | 'onRemove'
> & {
  item: ListItem;
  editing: EditedField | null;
  onEdit: (field: EditedField) => void;
  onClose: () => void;
  initialError: string | null;
};

function ItemRow({
  item,
  zones,
  editing,
  onEdit,
  onClose,
  onMark,
  onSetQuantity,
  onChangeZone,
  onRemove,
  initialError,
}: ItemRowProps) {
  const [quantity, setQuantity] = useState(item.quantity ?? '');
  const [zoneDraft, setZoneDraft] = useState<ZoneDraft>({
    ...EMPTY_ZONE_DRAFT,
    zoneId: item.zone.id,
  });
  const [zoneError, setZoneError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState(initialError);

  const quantityLabel = `Quantity for ${item.product.name}`;

  function handleEdit(field: EditedField) {
    setQuantity(item.quantity ?? '');
    setZoneDraft({ ...EMPTY_ZONE_DRAFT, zoneId: item.zone.id });
    setZoneError(null);
    setError(null);
    onEdit(field);
  }

  function handleChangeZoneDraft(draft: ZoneDraft) {
    setZoneDraft(draft);
    setZoneError(null);
  }

  function handleCancel() {
    setError(null);
    onClose();
  }

  async function handleSaveQuantity() {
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

  async function handleSaveZone() {
    if (saving) {
      return;
    }
    const zone = zoneChoice(zoneDraft, zones ?? []);
    if (!zone) {
      setZoneError(NO_ZONE_MESSAGE);
      return;
    }
    if ('zoneId' in zone && zone.zoneId === item.zone.id) {
      onClose();
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const result = await onChangeZone(item, zone);
      if (result.ok) {
        onClose();
      } else {
        setError(ZONE_MESSAGES[result.reason]);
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
          {editing === 'quantity' ? (
            <TextField
              label={quantityLabel}
              value={quantity}
              onChangeText={setQuantity}
              maxLength={QUANTITY_MAX_LENGTH}
              editable={!saving}
              onSubmitEditing={handleSaveQuantity}
            />
          ) : (
            <ZonePicker
              productName={item.product.name}
              zones={zones ?? []}
              draft={zoneDraft}
              onChange={handleChangeZoneDraft}
              onSubmit={handleSaveZone}
              error={zoneError ?? undefined}
              disabled={saving}
              onCard
            />
          )}
          <View style={styles.actions}>
            <View style={styles.action}>
              <Button
                title="Save"
                onPress={editing === 'quantity' ? handleSaveQuantity : handleSaveZone}
                loading={saving}
              />
            </View>
            <View style={styles.action}>
              <Button title="Cancel" onPress={handleCancel} disabled={saving} variant="secondary" />
            </View>
          </View>
        </>
      ) : (
        <View style={styles.actions}>
          <View style={styles.rowAction}>
            <Button
              title={item.quantity ?? 'Add quantity'}
              accessibilityLabel={quantityLabel}
              accessibilityValue={item.quantity ?? undefined}
              onPress={() => handleEdit('quantity')}
              disabled={saving || removing}
              variant="secondary"
              compact
            />
          </View>
          <View style={styles.rowAction}>
            <Button
              title="Zone"
              accessibilityLabel={`Change zone for ${item.product.name}`}
              onPress={() => handleEdit('zone')}
              disabled={saving || removing || !zones}
              variant="secondary"
              compact
            />
          </View>
          <View style={styles.rowAction}>
            <Button
              title="Remove"
              accessibilityLabel={`Remove ${item.product.name}`}
              onPress={handleRemove}
              disabled={saving}
              loading={removing}
              variant="secondary"
              compact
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
  // As wide as its text needs, so three fit next to each other on a phone.
  rowAction: {
    flexGrow: 1,
    flexShrink: 1,
  },
});
