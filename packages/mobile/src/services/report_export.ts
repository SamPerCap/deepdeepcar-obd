import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { buildReportHtml, hasReportContent } from '@/lib/report_html';
import type { HealthReportData } from '@/store/health_report_store';
import { logInfo } from '@/lib/logger';
import { saveReportEvent } from '@/services/history_repository';

const REPORT_KEYS = ['dtc', 'preItv', 'usedCar', 'health', 'drift'] as const;

/** SPEC 0053 — generates the PDF with expo-print and opens the share sheet. */
export async function exportHealthReport(data: HealthReportData): Promise<void> {
  if (!hasReportContent(data)) throw new Error('Nada que exportar: ejecuta antes alguna comprobación.');
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing not available on this device');
  const { uri } = await Print.printToFileAsync({ html: buildReportHtml(data) });
  const sections = REPORT_KEYS.filter((k) => data[k] !== null);
  logInfo('report_export', 'report PDF generated', { sections });
  void saveReportEvent(sections); // UI paso 3: Historial
  await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: 'Compartir informe', UTI: 'com.adobe.pdf' });
}
