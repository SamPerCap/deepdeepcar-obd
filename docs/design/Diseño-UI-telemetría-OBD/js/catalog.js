(function (global) {
  'use strict';

  var CATALOG = {
    rpm: { category: 'Motor', label: 'RPM', kind: 'line', unit: 'rpm', max: 8000, decimals: 0, initial: 1100, lineColor: 'oklch(78% 0.16 195)' },
    speed: { category: 'Motor', label: 'Velocidad', kind: 'line', unit: 'km/h', max: 260, decimals: 0, initial: 0, lineColor: 'oklch(80% 0.15 80)' },
    engineLoad: { category: 'Motor', label: 'Carga del motor', kind: 'line', unit: '%', max: 100, decimals: 0, initial: 10, lineColor: 'oklch(74% 0.14 340)' },
    throttle: { category: 'Motor', label: 'Posición del acelerador', kind: 'line', unit: '%', max: 100, decimals: 0, initial: 0, lineColor: 'oklch(72% 0.15 35)' },

    turbo: {
      category: 'Admisión', label: 'Presión de turbo', kind: 'gauge', unit: 'bar', max: 2.4, decimals: 1, initial: 0.6,
      thresholds: [
        { limit: 1.6, state: 'ok', text: 'Presión nominal' },
        { limit: 2.0, state: 'warn', text: 'Presión alta' },
        { state: 'danger', text: 'Sobrepresión' }
      ]
    },
    intakeTemp: {
      category: 'Admisión', label: 'Temperatura de admisión', kind: 'gauge', unit: '°C', max: 60, decimals: 0, initial: 24,
      thresholds: [
        { limit: 45, state: 'ok', text: 'Normal' },
        { limit: 55, state: 'warn', text: 'Elevada' },
        { state: 'danger', text: 'Crítica' }
      ]
    },
    maf: { category: 'Admisión', label: 'Caudal de aire (MAF)', kind: 'line', unit: 'g/s', max: 400, decimals: 0, initial: 10, lineColor: 'oklch(70% 0.14 250)' },

    oilTemp: {
      category: 'Lubricación', label: 'Temperatura de aceite', kind: 'gauge', unit: '°C', max: 150, decimals: 0, initial: 82,
      thresholds: [
        { limit: 120, state: 'ok', text: 'Normal' },
        { limit: 135, state: 'warn', text: 'Elevada' },
        { state: 'danger', text: 'Crítica' }
      ]
    },
    oilPressure: {
      category: 'Lubricación', label: 'Presión de aceite', kind: 'gauge', unit: 'bar', max: 5, decimals: 1, initial: 1.4,
      thresholds: [
        { limit: 1.0, state: 'danger', text: 'Baja' },
        { limit: 1.5, state: 'warn', text: 'Vigilar' },
        { state: 'ok', text: 'Normal' }
      ]
    },
    coolant: {
      category: 'Lubricación', label: 'Temperatura de refrigerante', kind: 'gauge', unit: '°C', max: 120, decimals: 0, initial: 91,
      thresholds: [
        { limit: 100, state: 'ok', text: 'Normal' },
        { limit: 105, state: 'warn', text: 'Elevada' },
        { state: 'danger', text: 'Crítica' }
      ]
    },

    exhaustTemp: {
      category: 'Escape', label: 'Temperatura de gases de escape', kind: 'gauge', unit: '°C', max: 950, decimals: 0, initial: 320,
      thresholds: [
        { limit: 750, state: 'ok', text: 'Normal' },
        { limit: 880, state: 'warn', text: 'Elevada' },
        { state: 'danger', text: 'Crítica' }
      ]
    },
    o2Bank1: { category: 'Escape', label: 'Sensor de oxígeno · Banco 1', kind: 'line', unit: 'V', max: 1, decimals: 2, initial: 0.4, lineColor: 'oklch(76% 0.13 150)' },

    battery: {
      category: 'Eléctrico', label: 'Voltaje de batería', kind: 'gauge', unit: 'V', max: 15, decimals: 1, initial: 12.6,
      thresholds: [
        { limit: 12.0, state: 'danger', text: 'Bajo' },
        { limit: 12.3, state: 'warn', text: 'Vigilar' },
        { state: 'ok', text: 'Óptimo' }
      ]
    },

    ambientTemp: {
      category: 'Ambiente', label: 'Temperatura ambiente', kind: 'gauge', unit: '°C', max: 50, decimals: 0, initial: 19,
      thresholds: [
        { limit: 35, state: 'ok', text: 'Normal' },
        { limit: 42, state: 'warn', text: 'Elevada' },
        { state: 'danger', text: 'Extrema' }
      ]
    }
  };

  var CATEGORY_ORDER = ['Motor', 'Admisión', 'Lubricación', 'Escape', 'Eléctrico', 'Ambiente'];
  var HISTORY_LEN = 90;
  var CIRC = 2 * Math.PI * 82;
  var STATE_VAR = { ok: '--success', warn: '--warn', danger: '--danger' };

  var MAX_WIDGETS = 3;
  var STORAGE_KEY = 'revlink:telemetryWidgets';
  var DEFAULT_PINNED = ['rpm', 'turbo', 'oilTemp'];

  function loadPinned() {
    try {
      var saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (Array.isArray(saved) && saved.length) {
        var valid = saved.filter(function (k) { return CATALOG[k]; });
        if (valid.length) return valid.slice(0, MAX_WIDGETS);
      }
    } catch (_) {}
    return DEFAULT_PINNED.slice();
  }
  function savePinned(pinned) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(pinned)); } catch (_) {}
  }

  function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }

  function computeState(cfg, value) {
    for (var i = 0; i < cfg.thresholds.length; i++) {
      var t = cfg.thresholds[i];
      if (t.limit === undefined || value <= t.limit) return t;
    }
    return cfg.thresholds[cfg.thresholds.length - 1];
  }

  function formatValue(cfg, value) {
    if (cfg.decimals === 0) return Math.round(value).toLocaleString('es-ES');
    return value.toFixed(cfg.decimals);
  }

  function createSimulator() {
    var values = {};
    var history = {};
    Object.keys(CATALOG).forEach(function (k) {
      values[k] = CATALOG[k].initial;
      if (CATALOG[k].kind === 'line') history[k] = new Array(HISTORY_LEN).fill(CATALOG[k].initial);
    });
    var throttlePhase = 0;

    function tick() {
      throttlePhase += 0.06 + Math.random() * 0.04;
      var wave = Math.sin(throttlePhase) * 0.5 + 0.5;

      var targetRpm = 1000 + wave * 5800 + (Math.random() - 0.5) * 300;
      values.rpm += (targetRpm - values.rpm) * 0.18;
      values.rpm = clamp(values.rpm, 750, 7200);

      var targetSpeed = wave * 210 + (Math.random() - 0.5) * 8;
      values.speed += (targetSpeed - values.speed) * 0.12;
      values.speed = clamp(values.speed, 0, 260);

      var targetLoad = 8 + wave * 88;
      values.engineLoad += (targetLoad - values.engineLoad) * 0.15;
      values.engineLoad = clamp(values.engineLoad, 0, 100);

      var targetThrottle = wave * 96 + (Math.random() - 0.5) * 6;
      values.throttle += (targetThrottle - values.throttle) * 0.25;
      values.throttle = clamp(values.throttle, 0, 100);

      values.turbo += (Math.random() - 0.42) * 0.18;
      values.turbo = clamp(values.turbo, 0, 2.4);

      var targetIntake = 22 + wave * 18;
      values.intakeTemp += (targetIntake - values.intakeTemp) * 0.05;
      values.intakeTemp = clamp(values.intakeTemp, 10, 60);

      var targetMaf = 8 + wave * 260;
      values.maf += (targetMaf - values.maf) * 0.2;
      values.maf = clamp(values.maf, 0, 400);

      var targetOil = 78 + wave * 45;
      values.oilTemp += (targetOil - values.oilTemp) * 0.03;
      values.oilTemp = clamp(values.oilTemp, 40, 150);

      var targetOilP = 1.0 + (values.rpm / 8000) * 3.3;
      values.oilPressure += (targetOilP - values.oilPressure) * 0.12;
      values.oilPressure = clamp(values.oilPressure, 0, 5);

      var targetCoolant = 88 + wave * 10;
      values.coolant += (targetCoolant - values.coolant) * 0.02;
      values.coolant = clamp(values.coolant, 60, 120);

      var targetExhaust = 320 + wave * 520;
      values.exhaustTemp += (targetExhaust - values.exhaustTemp) * 0.06;
      values.exhaustTemp = clamp(values.exhaustTemp, 150, 950);

      values.o2Bank1 += (Math.random() - 0.5) * 0.35;
      values.o2Bank1 = clamp(values.o2Bank1, 0.05, 0.95);

      values.battery += (Math.random() - 0.5) * 0.05;
      values.battery = clamp(values.battery, 11.6, 13.4);

      values.ambientTemp += (Math.random() - 0.5) * 0.08;
      values.ambientTemp = clamp(values.ambientTemp, 5, 35);

      Object.keys(history).forEach(function (k) { history[k].push(values[k]); history[k].shift(); });
    }

    return { values: values, history: history, tick: tick };
  }

  global.RevlinkCatalog = {
    CATALOG: CATALOG,
    CATEGORY_ORDER: CATEGORY_ORDER,
    HISTORY_LEN: HISTORY_LEN,
    CIRC: CIRC,
    STATE_VAR: STATE_VAR,
    MAX_WIDGETS: MAX_WIDGETS,
    computeState: computeState,
    formatValue: formatValue,
    createSimulator: createSimulator,
    loadPinned: loadPinned,
    savePinned: savePinned
  };
})(window);
