import { StyleSheet, View } from 'react-native';

import { Chip } from '@/components/chip';
import { TextField } from '@/components/text-field';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import type { ZoneChoice } from '@/lib/list-items';
import { ZONE_NAME_MAX_LENGTH, type Zone } from '@/lib/store';

export const NO_ZONE_MESSAGE = 'Choose a zone or type a new one.';

/** What is chosen so far: one of the store's zones or a typed name, never both. */
export type ZoneDraft = { zoneId: string | null; newZoneName: string };

export const EMPTY_ZONE_DRAFT: ZoneDraft = { zoneId: null, newZoneName: '' };

/** The zone to send, or `null` when none is chosen (or the chosen one is gone). */
export function zoneChoice({ zoneId, newZoneName }: ZoneDraft, zones: Zone[]): ZoneChoice {
  if (newZoneName.trim()) {
    return { newZoneName: newZoneName.trim() };
  }
  const chosen = zones.find((zone) => zone.id === zoneId);
  return chosen ? { zoneId: chosen.id } : null;
}

export type ZonePickerProps = {
  productName: string;
  /** The store's zones in route order. */
  zones: Zone[];
  draft: ZoneDraft;
  onChange: (draft: ZoneDraft) => void;
  onSubmit: () => void;
  error?: string;
  disabled?: boolean;
  /** Set inside a `Card`, so the zones stand out from it. */
  onCard?: boolean;
};

/** Chooses the zone of one product: an existing zone or the name of a new one. */
export function ZonePicker({
  productName,
  zones,
  draft,
  onChange,
  onSubmit,
  error,
  disabled = false,
  onCard = false,
}: ZonePickerProps) {
  const title = `Zone for ${productName}`;

  return (
    <View style={styles.picker}>
      <ThemedText type="smallBold">{title}</ThemedText>
      {zones.length > 0 ? (
        <View accessibilityRole="radiogroup" accessibilityLabel={title} style={styles.chips}>
          {zones.map((zone) => (
            <Chip
              key={zone.id}
              label={zone.name}
              selected={zone.id === draft.zoneId}
              onPress={() => onChange({ zoneId: zone.id, newZoneName: '' })}
              disabled={disabled}
              onCard={onCard}
            />
          ))}
        </View>
      ) : null}
      <TextField
        label="New zone"
        value={draft.newZoneName}
        onChangeText={(newZoneName) => onChange({ zoneId: null, newZoneName })}
        error={error}
        maxLength={ZONE_NAME_MAX_LENGTH}
        editable={!disabled}
        onSubmitEditing={onSubmit}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  picker: {
    gap: Spacing.two,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
});
