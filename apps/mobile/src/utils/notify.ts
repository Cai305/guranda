import { Alert, Platform } from 'react-native';

/** A message the user sees on every platform: React Native's Alert does nothing on the web. */
export function notify(title: string, message?: string): void {
  if (Platform.OS === 'web') window.alert(message ? `${title}\n\n${message}` : title);
  else Alert.alert(title, message);
}
