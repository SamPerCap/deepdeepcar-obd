import * as Clipboard from 'expo-clipboard';

/** Copies text to the system clipboard. Single import point of expo-clipboard. */
export async function copyToClipboard(text: string): Promise<void> {
  await Clipboard.setStringAsync(text);
}
