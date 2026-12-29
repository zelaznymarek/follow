import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Chip } from '@/components/chip';
import { ProductSuggestions } from '@/components/product-suggestions';
import { TextField } from '@/components/text-field';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { type NewListItem, QUANTITY_MAX_LENGTH, type ZoneChoice } from '@/lib/list-items';
import {
  findProduct,
  PRODUCT_NAME_MAX_LENGTH,
  type Product,
  suggestProducts,
} from '@/lib/products';
import type { RequestResult } from '@/lib/request';
import { ZONE_NAME_MAX_LENGTH, type Zone } from '@/lib/store';

const MESSAGES = {
  empty: 'Enter a product name.',
  noZone: 'Choose a zone or type a new one.',
  offline: 'Adding a product needs a connection.',
  error: "Couldn't add the product. Try again.",
} as const;

export type AddProductFormProps = {
  /** The remembered products; a name matching one is added with its zone. */
  products: Product[];
  /** The store's zones in route order. */
  zones: Zone[];
  /** Products already on the list; they are suggested but cannot be picked. */
  listedProductIds: string[];
  onAdd: (input: Omit<NewListItem, 'listId'>) => Promise<RequestResult<string, 'duplicate'>>;
  /** Called when the items, products or zones on screen may be out of date. */
  onAdded: () => void;
  /** Starts with a typed name; only for showing the form's states on the kitchen sink. */
  initialName?: string;
};

/** Adds a product to a list; stays open after an add so several products go in one after another. */
export function AddProductForm({
  products,
  zones,
  listedProductIds,
  onAdd,
  onAdded,
  initialName = '',
}: AddProductFormProps) {
  const [name, setName] = useState(initialName);
  /** The name comes from a suggestion, so there is nothing left to suggest until it is edited. */
  const [picked, setPicked] = useState(false);
  const [quantity, setQuantity] = useState('');
  const [zoneId, setZoneId] = useState<string | null>(null);
  const [newZoneName, setNewZoneName] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [zoneError, setZoneError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const trimmedName = name.trim();
  const known = findProduct(products, name);
  const knownZone = known && zones.find((zone) => zone.id === known.zoneId);

  const suggestions = picked ? [] : suggestProducts(products, name);
  const asksForZone = trimmedName !== '' && !known;

  /** The zone for a new product, or `null` when none is chosen (or the chosen one is gone). */
  function chosenZone(): ZoneChoice {
    if (newZoneName.trim()) {
      return { newZoneName: newZoneName.trim() };
    }
    const chosen = zones.find((zone) => zone.id === zoneId);
    return chosen ? { zoneId: chosen.id } : null;
  }

  function handleChooseZone(id: string) {
    setZoneId(id);
    setNewZoneName('');
    setZoneError(null);
  }

  function handleChangeNewZone(text: string) {
    setNewZoneName(text);
    setZoneId(null);
    setZoneError(null);
  }

  function handleChangeName(text: string) {
    setName(text);
    setPicked(false);
    setNameError(null);
    setZoneError(null);
  }

  function handlePick(product: Product) {
    handleChangeName(product.name);
    setPicked(true);
  }

  async function handleAdd() {
    if (submitting) {
      return;
    }
    if (!trimmedName) {
      setNameError(MESSAGES.empty);
      return;
    }
    const zone = asksForZone ? chosenZone() : null;
    if (asksForZone && !zone) {
      setZoneError(MESSAGES.noZone);
      return;
    }
    setSubmitting(true);
    setNameError(null);
    setZoneError(null);
    setFormError(null);
    try {
      const result = await onAdd({ name: trimmedName, quantity, zone });
      if (result.ok) {
        setName('');
        setQuantity('');
        setZoneId(null);
        setNewZoneName('');
        onAdded();
        return;
      }
      if (result.reason === 'duplicate') {
        setNameError(`${known?.name ?? trimmedName} is already on this list.`);
      } else {
        setFormError(MESSAGES[result.reason]);
      }
      if (result.reason !== 'offline') {
        // The refusal may come from data this screen hasn't loaded yet: an earlier add that timed out
        // but landed, or a product or zone changed on another device.
        onAdded();
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <View style={styles.form}>
      <TextField
        label="Product"
        value={name}
        onChangeText={handleChangeName}
        error={nameError ?? undefined}
        maxLength={PRODUCT_NAME_MAX_LENGTH}
        editable={!submitting}
        onSubmitEditing={handleAdd}
      />
      <ProductSuggestions
        products={suggestions}
        zones={zones}
        listedProductIds={listedProductIds}
        onPick={handlePick}
        disabled={submitting}
      />
      {knownZone ? (
        <ThemedText type="small" themeColor="textSecondary">
          {`Zone: ${knownZone.name}`}
        </ThemedText>
      ) : null}
      <TextField
        label="Quantity (optional)"
        value={quantity}
        onChangeText={setQuantity}
        maxLength={QUANTITY_MAX_LENGTH}
        editable={!submitting}
        onSubmitEditing={handleAdd}
      />
      {asksForZone ? (
        <View style={styles.zoneStep}>
          <ThemedText type="smallBold">{`Zone for ${trimmedName}`}</ThemedText>
          {zones.length > 0 ? (
            <View
              accessibilityRole="radiogroup"
              accessibilityLabel={`Zone for ${trimmedName}`}
              style={styles.chips}>
              {zones.map((zone) => (
                <Chip
                  key={zone.id}
                  label={zone.name}
                  selected={zone.id === zoneId}
                  onPress={() => handleChooseZone(zone.id)}
                  disabled={submitting}
                />
              ))}
            </View>
          ) : null}
          <TextField
            label="New zone"
            value={newZoneName}
            onChangeText={handleChangeNewZone}
            error={zoneError ?? undefined}
            maxLength={ZONE_NAME_MAX_LENGTH}
            editable={!submitting}
            onSubmitEditing={handleAdd}
          />
        </View>
      ) : null}
      {formError ? (
        <ThemedText
          accessibilityRole="alert"
          accessibilityLiveRegion="assertive"
          themeColor="error">
          {formError}
        </ThemedText>
      ) : null}
      <Button title="Add" onPress={handleAdd} loading={submitting} />
    </View>
  );
}

const styles = StyleSheet.create({
  form: {
    gap: Spacing.three,
    marginTop: Spacing.three,
  },
  zoneStep: {
    gap: Spacing.two,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
});
