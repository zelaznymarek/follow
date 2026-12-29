import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { ProductSuggestions } from '@/components/product-suggestions';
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
import { type NewListItem, QUANTITY_MAX_LENGTH } from '@/lib/list-items';
import {
  findProduct,
  PRODUCT_NAME_MAX_LENGTH,
  type Product,
  suggestProducts,
} from '@/lib/products';
import type { RequestResult } from '@/lib/request';
import type { Zone } from '@/lib/store';

const MESSAGES = {
  empty: 'Enter a product name.',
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
  const [zoneDraft, setZoneDraft] = useState(EMPTY_ZONE_DRAFT);
  const [nameError, setNameError] = useState<string | null>(null);
  const [zoneError, setZoneError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const trimmedName = name.trim();
  const known = findProduct(products, name);
  const knownZone = known && zones.find((zone) => zone.id === known.zoneId);

  const suggestions = picked ? [] : suggestProducts(products, name);
  const asksForZone = trimmedName !== '' && !known;

  function handleChangeZone(draft: ZoneDraft) {
    setZoneDraft(draft);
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
    const zone = asksForZone ? zoneChoice(zoneDraft, zones) : null;
    if (asksForZone && !zone) {
      setZoneError(NO_ZONE_MESSAGE);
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
        setZoneDraft(EMPTY_ZONE_DRAFT);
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
        <ZonePicker
          productName={trimmedName}
          zones={zones}
          draft={zoneDraft}
          onChange={handleChangeZone}
          onSubmit={handleAdd}
          error={zoneError ?? undefined}
          disabled={submitting}
        />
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
});
