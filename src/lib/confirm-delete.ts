import { Alert, Platform } from 'react-native';

export type ConfirmDeleteOptions = {
  title: string;
  message: string;
  /** The text of the confirming button; on web the browser names its own buttons. */
  confirmLabel?: string;
};

/** Resolves `true` only when the user confirms. `Alert.alert` buttons do not run on web. */
export function confirmDelete({
  title,
  message,
  confirmLabel = 'Delete',
}: ConfirmDeleteOptions): Promise<boolean> {
  if (Platform.OS === 'web') {
    return Promise.resolve(window.confirm(`${title} ${message}`));
  }
  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: confirmLabel, style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) }
    );
  });
}
