import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { serializeTraceJsonl } from '@/core/value_objects/session_trace';
import { anonymizeTrace } from '@/lib/trace_anonymizer';
import { loadRecordingTrace } from '@/services/session_recording_repository';

/**
 * SPEC 0044 — exports an ANONYMISED recording as .jsonl to the cache and opens
 * the Android share sheet. It is not deleted after sharing (on Android
 * shareAsync may resolve before the target app reads the file): previous
 * exports are cleaned up when the next one starts.
 */
const EXPORT_DIR = `${FileSystem.cacheDirectory}traces/`;

export async function exportRecording(id: number): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing not available on this device');
  const trace = anonymizeTrace(await loadRecordingTrace(id));
  await FileSystem.deleteAsync(EXPORT_DIR, { idempotent: true }).catch(() => undefined);
  await FileSystem.makeDirectoryAsync(EXPORT_DIR, { intermediates: true });
  const uri = `${EXPORT_DIR}ddc-trace-${id}.jsonl`;
  await FileSystem.writeAsStringAsync(uri, serializeTraceJsonl(trace));
  await Sharing.shareAsync(uri, { mimeType: 'text/plain', dialogTitle: 'Exportar traza' });
}
