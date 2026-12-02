#!/usr/bin/env node
/**
 * SPEC 0044 — genera assets/traces/demo_gasolina.json: traza SINTÉTICA (sin VIN
 * ni MAC reales) de un motor de gasolina al ralentí → circulando. Formato
 * ddc-trace v1 ya parseado ({header, frames}) para que Metro lo empaquete como
 * JSON. Determinista (sin Math.random). Uso: node scripts/generate_demo_trace.js
 */
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'assets', 'traces', 'demo_gasolina.json');
const hex = (s) => Buffer.from(s, 'ascii').toString('hex');
const h2 = (n) => n.toString(16).toUpperCase().padStart(2, '0');

const frames = [];
let t = 0;
const push = (dir, text) => frames.push({ seq: frames.length, tMs: t, dir, hex: text === '' ? '' : hex(text) });
const exchange = (cmd, reply, latency = 40) => {
  push('tx', cmd + '\r');
  t += latency;
  push('rx', reply + '\r\r>');
  t += 10;
};

push('open', '');
push('drain', '');
exchange('ATZ', 'ELM327 v1.5', 300);
for (const at of ['ATE0', 'ATL0', 'ATS0', 'ATH0', 'ATSP0', 'ATSH7E0']) exchange(at, 'OK');
exchange('1003', '5003003201F4'); // DiagnosticSessionControl extended (positivo)

// PIDs soportados en el bloque 01-20: 04 carga, 05 refrigerante, 0C rpm, 0D velocidad, 0F aire admisión, 11 acelerador.
const SUPPORTED = [0x04, 0x05, 0x0c, 0x0d, 0x0f, 0x11];
let bitmap = 0;
for (const pid of SUPPORTED) bitmap |= 1 << (32 - pid);
exchange('0100', '4100' + (bitmap >>> 0).toString(16).toUpperCase().padStart(8, '0'), 80);

// 60 ciclos de lectura: calentamiento + rampa de rpm/velocidad (curvas suaves deterministas).
for (let i = 0; i < 60; i++) {
  const phase = i / 59;
  const rpm = Math.round(800 + 1800 * Math.sin(phase * Math.PI) ** 2);
  const speed = Math.round(70 * Math.sin(phase * Math.PI) ** 2);
  const coolant = Math.round(60 + 30 * phase); // ºC
  const load = Math.round(20 + 45 * Math.sin(phase * Math.PI) ** 2); // %
  const throttle = Math.round(12 + 30 * Math.sin(phase * Math.PI) ** 2); // %
  const iat = 25 + (i % 3); // ºC
  const raw = rpm * 4;
  exchange('010C', '410C' + h2(raw >> 8) + h2(raw & 0xff));
  exchange('010D', '410D' + h2(speed));
  exchange('0105', '4105' + h2(coolant + 40));
  exchange('0104', '4104' + h2(Math.round((load * 255) / 100)));
  exchange('0111', '4111' + h2(Math.round((throttle * 255) / 100)));
  exchange('010F', '410F' + h2(iat + 40));
}
push('close', '');

const trace = {
  header: {
    format: 'ddc-trace',
    version: 1,
    startedAt: null,
    appVersion: 'synthetic',
    adapter: {},
    note: 'Traza sintética de demo (gasolina). Sin datos de vehículo real.'
  },
  frames
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(trace) + '\n');
console.log(`wrote ${frames.length} frames to ${OUT}`);
