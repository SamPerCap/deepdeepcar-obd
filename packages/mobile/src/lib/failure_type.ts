/**
 * SPEC 0086 RF5: failure type, the third byte of a UDS fault code (SAE J2012-DA), in Spanish.
 * The subtype list follows Caruspex's `failure_types.rs` (MIT); the Spanish texts are ours.
 */

/** Category by high nibble, used for a subtype the list below does not have. */
const CATEGORIES: readonly string[] = [
  'fallo eléctrico general',
  'fallo eléctrico',
  'fallo de señal',
  'fallo de señal de frecuencia o PWM',
  'fallo interno de la centralita',
  'fallo de programación o configuración',
  'fallo de algoritmo',
  'fallo mecánico',
  'fallo de señal o mensaje del bus',
  'fallo de un componente'
];

const SUBTYPES: Readonly<Record<number, string>> = {
  0x01: 'fallo eléctrico general',
  0x02: 'fallo de señal general',
  0x03: 'fallo de señal FM o PWM',
  0x04: 'fallo interno del sistema',
  0x05: 'fallo de programación del sistema',
  0x06: 'fallo de algoritmo',
  0x07: 'fallo mecánico',
  0x08: 'fallo de señal o mensaje del bus',
  0x09: 'fallo de un componente',
  0x11: 'cortocircuito a masa',
  0x12: 'cortocircuito a positivo',
  0x13: 'circuito abierto',
  0x14: 'cortocircuito a masa o circuito abierto',
  0x15: 'cortocircuito a positivo o circuito abierto',
  0x16: 'tensión del circuito por debajo del límite',
  0x17: 'tensión del circuito por encima del límite',
  0x18: 'corriente del circuito por debajo del límite',
  0x19: 'corriente del circuito por encima del límite',
  0x1a: 'resistencia del circuito por debajo del límite',
  0x1b: 'resistencia del circuito por encima del límite',
  0x1c: 'tensión del circuito fuera de rango',
  0x1d: 'corriente del circuito fuera de rango',
  0x1e: 'resistencia del circuito fuera de rango',
  0x1f: 'fallo intermitente del circuito',
  0x21: 'amplitud de la señal por debajo del mínimo',
  0x22: 'amplitud de la señal por encima del máximo',
  0x23: 'señal fija en nivel bajo',
  0x24: 'señal fija en nivel alto',
  0x25: 'forma de onda de la señal incorrecta',
  0x26: 'la señal cambia más despacio de lo debido',
  0x27: 'la señal cambia más rápido de lo debido',
  0x28: 'nivel de referencia de la señal fuera de rango o fallo de ajuste a cero',
  0x29: 'señal no válida',
  0x2a: 'señal fija dentro del rango',
  0x2b: 'señal acoplada con otra',
  0x2f: 'señal errática',
  0x31: 'sin señal',
  0x32: 'tiempo en nivel bajo de la señal inferior al mínimo',
  0x33: 'tiempo en nivel bajo de la señal superior al máximo',
  0x34: 'tiempo en nivel alto de la señal inferior al mínimo',
  0x35: 'tiempo en nivel alto de la señal superior al máximo',
  0x36: 'frecuencia de la señal demasiado baja',
  0x37: 'frecuencia de la señal demasiado alta',
  0x38: 'frecuencia de la señal incorrecta',
  0x39: 'la señal tiene pocos impulsos',
  0x3a: 'la señal tiene demasiados impulsos',
  0x41: 'error de suma de comprobación',
  0x42: 'fallo de memoria',
  0x43: 'fallo de memoria especial',
  0x44: 'fallo de la memoria de datos',
  0x45: 'fallo de la memoria de programa',
  0x46: 'fallo de la memoria de calibración o parámetros',
  0x47: 'fallo del procesador de vigilancia o de seguridad',
  0x48: 'fallo del programa de supervisión',
  0x49: 'fallo electrónico interno',
  0x4a: 'componente incorrecto montado',
  0x4b: 'temperatura excesiva',
  0x51: 'sin programar',
  0x52: 'sin activar',
  0x53: 'desactivado',
  0x54: 'falta la calibración',
  0x55: 'sin configurar',
  0x56: 'configuración no válida o incompatible',
  0x57: 'componente de software no válido o incompatible',
  0x61: 'error en el cálculo de la señal',
  0x62: 'error en la comparación de señales',
  0x63: 'tiempo de protección del circuito o componente agotado',
  0x64: 'señal no plausible',
  0x65: 'la señal cambia o se activa menos veces de lo debido',
  0x66: 'la señal cambia o se activa más veces de lo debido',
  0x67: 'señal incorrecta después de un suceso',
  0x68: 'información de suceso',
  0x71: 'actuador atascado',
  0x72: 'actuador atascado abierto',
  0x73: 'actuador atascado cerrado',
  0x74: 'el actuador patina',
  0x75: 'no se puede alcanzar la posición de emergencia',
  0x76: 'posición de montaje incorrecta',
  0x77: 'no se puede alcanzar la posición ordenada',
  0x78: 'alineación o ajuste incorrectos',
  0x79: 'fallo del varillaje mecánico',
  0x7a: 'fuga de líquido o fallo de estanqueidad',
  0x7b: 'nivel de líquido bajo',
  0x81: 'datos serie no válidos recibidos',
  0x82: 'contador de mensajes incorrecto o sin actualizar',
  0x83: 'valor de protección de la señal incorrecto',
  0x84: 'señal por debajo del rango permitido',
  0x85: 'señal por encima del rango permitido',
  0x86: 'señal recibida no válida',
  0x87: 'falta un mensaje',
  0x88: 'bus desconectado (bus off)',
  0x91: 'parámetro fuera de especificación',
  0x92: 'funcionamiento incorrecto',
  0x93: 'no funciona',
  0x94: 'funcionamiento inesperado',
  0x95: 'montaje incorrecto',
  0x96: 'fallo interno del componente',
  0x97: 'componente o sistema obstruido o bloqueado',
  0x98: 'temperatura excesiva del componente o sistema'
};

/** Text of a failure type byte; null for 00 (the unit gives no subtype). */
export function failureTypeText(byte: number): string | null {
  if (byte === 0) return null;
  if (byte >= 0xf0) return 'específico del fabricante';
  return SUBTYPES[byte] ?? CATEGORIES[byte >> 4] ?? `tipo de fallo ${byte.toString(16).toUpperCase().padStart(2, '0')}`;
}

/** Failure type of a full UDS code («B1234-1B»); null without one. */
export function udsFailureTypeText(udsCode: string | undefined): string | null {
  const suffix = /-([0-9A-F]{2})$/i.exec(udsCode ?? '')?.[1];
  return suffix === undefined ? null : failureTypeText(parseInt(suffix, 16));
}
