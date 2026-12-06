import type { UnitIdentification } from '@/application/services/unit_identification';
import { ENGINE_ECU_ADDRESS, ecuName } from '@/core/constants/ecu_names';

export interface UnitCardField {
  readonly label: string;
  readonly value: string;
}

export interface UnitCard {
  readonly key: string;
  readonly title: string;
  readonly address: string;
  readonly fields: readonly UnitCardField[];
  /** Shown when the unit answered presence but no identification field. */
  readonly empty?: string;
}

const TEXT_LABELS: ReadonlyArray<readonly [keyof UnitIdentification, string]> = [
  ['ecuNameText', 'Nombre de la centralita'],
  ['partNumber', 'Referencia'],
  ['softwareVersion', 'Versión de software'],
  ['hardwareNumber', 'Hardware'],
  ['systemName', 'Sistema'],
  ['odxFile', 'Descripción de datos (ODX)']
];

const LIST_LABELS: ReadonlyArray<readonly [keyof UnitIdentification, string]> = [
  ['calibrationIds', 'Calibración (CALID)'],
  ['cvns', 'Verificación de calibración (CVN)']
];

const NO_IDENTIFICATION = 'Responde, pero no ha dado su identificación.';

function fieldsOf(card: UnitIdentification): UnitCardField[] {
  const out: UnitCardField[] = [];
  for (const [key, label] of TEXT_LABELS) {
    const v = card[key];
    if (typeof v === 'string') out.push({ label, value: v });
  }
  for (const [key, label] of LIST_LABELS) {
    const v = card[key];
    if (Array.isArray(v) && v.length > 0) out.push({ label, value: v.join(', ') });
  }
  return out;
}

/** SPEC 0061 RF5: Explorer cards of the units found, engine first, then by address. */
export function unitCards(identifications: readonly UnitIdentification[]): UnitCard[] {
  return [...identifications]
    .sort((a, b) => Number(b.ecuAddress === ENGINE_ECU_ADDRESS) - Number(a.ecuAddress === ENGINE_ECU_ADDRESS) || a.ecuAddress.localeCompare(b.ecuAddress))
    .map((card) => {
      const fields = fieldsOf(card);
      const base = { key: card.ecuAddress, title: ecuName(card.ecuAddress), address: card.ecuAddress, fields };
      return fields.length > 0 ? base : { ...base, empty: NO_IDENTIFICATION };
    });
}
