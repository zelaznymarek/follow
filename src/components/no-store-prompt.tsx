import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';

/** Stands in for the add form until the user has a store, since a new product needs a zone. */
export function NoStorePrompt({ onGoToStore }: { onGoToStore: () => void }) {
  return (
    <View style={styles.prompt}>
      <ThemedText>Set up your store before adding products.</ThemedText>
      <Button title="Go to Store" onPress={onGoToStore} variant="secondary" />
    </View>
  );
}

const styles = StyleSheet.create({
  prompt: {
    gap: Spacing.three,
    marginTop: Spacing.three,
  },
});
