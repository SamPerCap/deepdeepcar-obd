import * as Clipboard from 'expo-clipboard';

/** Copia texto al portapapeles del sistema. Único punto de import de expo-clipboard. */
export async function copyToClipboard(text: string): Promise<void> {
  await Clipboard.setStringAsync(text);
}
