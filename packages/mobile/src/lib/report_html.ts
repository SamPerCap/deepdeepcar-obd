import type { HealthReportData } from '@/store/health_report_store';
import { DRIFT_LABEL } from '@/application/services/drift_detection';
import { PRE_ITV_DISCLAIMER } from '@/application/services/pre_itv_service';
import { USED_CAR_DISCLAIMER } from '@/application/services/used_car_service';
import { HEALTH_CHECK_DISCLAIMER } from '@/application/services/health_check_service';
import { DTC_DISCLAIMER, SEVERITY_LABEL, VERDICT_LABEL, type Traffic } from '@/lib/health_view';
import { trafficBadge } from '@/lib/status_badge';
import { dtcDetailText } from '@/lib/dtc_detail';

/** SPEC 0053 — report HTML (pure). All variable text is escaped. */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

/** Partial VIN: manufacturer (3) + last 4. The full one identifies the car; the report is shared. */
export function maskVin(vin: string | null): string {
  if (!vin || vin.length !== 17) return 'no disponible';
  return `${vin.slice(0, 3)}${'*'.repeat(10)}${vin.slice(13)}`;
}

const COLOR: Readonly<Record<Traffic, string>> = { green: '#2e9e4f', amber: '#c98a00', red: '#c62828', grey: '#777' };
/** UI step 5b: color + icon + word (Correcto / Revisar / Problema / No disponible); the PDF may be printed in B/W. */
const dot = (t: Traffic): string => {
  const b = trafficBadge(t);
  return `<span class="dot" style="background:${COLOR[t]}"></span> <span class="st" style="color:${COLOR[t]}">${escapeHtml(`${b.icon} ${b.word}`)}</span>`;
};
const row = (t: Traffic, label: string, detail = ''): string =>
  `<tr><td>${dot(t)}</td><td><b>${escapeHtml(label)}</b>${detail ? `<br><span class="muted">${escapeHtml(detail)}</span>` : ''}</td></tr>`;
const section = (title: string, body: string, disclaimer: string): string =>
  `<h2>${escapeHtml(title)}</h2><table>${body}</table><p class="disc">${escapeHtml(disclaimer)}</p>`;

export function hasReportContent(d: HealthReportData): boolean {
  return Boolean(d.dtc || d.preItv || d.usedCar || d.health || (d.drift && d.drift.length));
}

export function buildReportHtml(d: HealthReportData, date: Date = new Date()): string {
  const parts: string[] = [];
  if (d.preItv) {
    parts.push(section('Pre-ITV', row(d.preItv.verdict, VERDICT_LABEL[d.preItv.verdict]) + d.preItv.checks.map((c) => row(c.traffic, c.message)).join(''), PRE_ITV_DISCLAIMER));
  }
  if (d.usedCar) {
    parts.push(
      section(
        'Revisión de segunda mano',
        row(d.usedCar.verdict, VERDICT_LABEL[d.usedCar.verdict]) +
          d.usedCar.checks.map((c) => row(c.traffic, c.label, c.message)).join('') +
          row('grey', `VIN: ${maskVin(d.usedCar.vin)}`),
        USED_CAR_DISCLAIMER
      )
    );
  }
  if (d.dtc) {
    const sevTraffic = { high: 'red', medium: 'amber', low: 'green', unknown: 'grey' } as const;
    const body = d.dtc.dtcs.length
      ? d.dtc.dtcs
          .map((x) => row(sevTraffic[x.severity], `${x.code} (${x.status === 'stored' ? 'confirmada' : 'pendiente'})`, `${dtcDetailText(x)} ${SEVERITY_LABEL[x.severity]}.`))
          .join('')
      : d.dtc.errors.length > 0
        ? row('grey', 'No se pudieron leer todas las averías', `Sin respuesta en: modo ${d.dtc.errors.map((e) => e.mode).join(', ')}.`)
        : row('green', 'Sin averías registradas ni pendientes');
    parts.push(section('Averías (DTC)', body, DTC_DISCLAIMER));
  }
  if (d.health) {
    parts.push(section('Chequeo de salud', row(d.health.verdict, VERDICT_LABEL[d.health.verdict]) + d.health.checks.map((c) => row(c.traffic, c.label, c.message)).join(''), HEALTH_CHECK_DISCLAIMER));
  }
  if (d.drift && d.drift.length) {
    parts.push(section('Evolución', d.drift.map((r) => row(r.traffic, DRIFT_LABEL[r.metric], r.message)).join(''), 'Comparado con los chequeos anteriores de este mismo coche.'));
  }
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
body{font-family:sans-serif;color:#222;margin:32px}h1{font-size:22px}h2{font-size:16px;margin-top:24px;border-bottom:1px solid #ddd}
table{border-collapse:collapse;width:100%}td{padding:4px;vertical-align:top}td:first-child{white-space:nowrap}.st{font-size:12px;font-weight:bold}.dot{display:inline-block;width:10px;height:10px;border-radius:5px}
.muted{color:#666;font-size:12px}.disc{color:#666;font-size:11px;font-style:italic}
</style></head><body><h1>Informe DeepDeepCar</h1><p class="muted">Fecha: ${date.toISOString().slice(0, 10)}. Generado en el teléfono a partir de la lectura OBD-II; solo lectura, no se ha borrado ninguna avería.</p>
${parts.join('\n')}
<p class="disc">Este informe es orientativo y no sustituye una inspección profesional.</p></body></html>`;
}
