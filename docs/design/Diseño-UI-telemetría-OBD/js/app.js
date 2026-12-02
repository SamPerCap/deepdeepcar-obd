(function () {
  'use strict';

  /* ============ Profile dropdown ============ */
  var profileTrigger = document.getElementById('profileTrigger');
  var profileDropdown = document.getElementById('profileDropdown');
  profileTrigger.addEventListener('click', function (e) {
    e.stopPropagation();
    var open = profileDropdown.classList.toggle('open');
    profileTrigger.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  document.addEventListener('click', function () {
    profileDropdown.classList.remove('open');
    profileTrigger.setAttribute('aria-expanded', 'false');
  });
  profileDropdown.querySelectorAll('a[href="#"]').forEach(function (a) {
    a.addEventListener('click', function (e) { e.preventDefault(); });
  });

  /* ============ Toast ============ */
  var toastEl = document.getElementById('toast');
  var toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 3200);
  }

  /* ============ Connection state ============ */
  var connPill = document.getElementById('connPill');
  var connLabel = document.getElementById('connLabel');
  var heroBadge = document.getElementById('heroBadge');
  var btnConnect = document.getElementById('btnConnect');
  var btnConnectLabel = document.getElementById('btnConnectLabel');

  function setConnState(state) {
    connPill.setAttribute('data-state', state);
    if (state === 'connected') {
      connLabel.textContent = 'Conectado · OBD-II';
      heroBadge.innerHTML = '<span class="pulse-dot" aria-hidden="true"></span>Enlace activo';
      btnConnectLabel.textContent = 'Dispositivo conectado';
    } else if (state === 'connecting') {
      connLabel.textContent = 'Sincronizando…';
      heroBadge.innerHTML = '<span class="scan-spinner" aria-hidden="true"></span>Sincronizando enlace';
      btnConnectLabel.textContent = 'Sincronizando…';
    } else {
      connLabel.textContent = 'Sin enlace';
      heroBadge.innerHTML = 'Sin enlace';
      btnConnectLabel.textContent = 'Reconectar dispositivo';
    }
  }

  btnConnect.addEventListener('click', function () {
    if (connPill.getAttribute('data-state') === 'connecting') return;
    setConnState('connecting');
    setTimeout(function () {
      setConnState('connected');
      toast('Conexión estable con la centralita ELM327.');
    }, 1500);
  });

  /* ============ Pair device modal ============ */
  var pairBackdrop = document.getElementById('pairBackdrop');
  var pairSub = document.getElementById('pairSub');
  var deviceList = document.getElementById('deviceList');
  var btnPair = document.getElementById('btnPair');
  var pairClose = document.getElementById('pairClose');

  var DEVICES = [
    { id: 'ELM327-A32F', name: 'OBD-II ELM327' },
    { id: 'ELM327-C910', name: 'OBD-II ELM327' },
    { id: 'VLINK-2091', name: 'VGate vLinker FS' }
  ];

  function openPairModal() {
    pairBackdrop.hidden = false;
    pairSub.textContent = 'Buscando centralitas Bluetooth cercanas…';
    deviceList.innerHTML = '';
    setTimeout(function () {
      pairSub.textContent = DEVICES.length + ' dispositivos encontrados cerca del vehículo.';
      DEVICES.forEach(function (d) {
        var li = document.createElement('li');
        li.className = 'device-row';
        li.innerHTML =
          '<span><b>' + d.name + '</b><br><span class="device-id">' + d.id + '</span></span>' +
          '<button type="button" data-id="' + d.id + '">Emparejar</button>';
        deviceList.appendChild(li);
      });
    }, 1100);
  }

  deviceList.addEventListener('click', function (e) {
    var btn = e.target.closest('button');
    if (!btn) return;
    btn.disabled = true;
    btn.textContent = 'Emparejando…';
    var id = btn.getAttribute('data-id');
    setTimeout(function () {
      btn.textContent = 'Emparejado ✓';
      toast('Emparejado con ' + id + '.');
      setTimeout(function () { pairBackdrop.hidden = true; }, 700);
    }, 1000);
  });

  btnPair.addEventListener('click', openPairModal);
  pairClose.addEventListener('click', function () { pairBackdrop.hidden = true; });
  pairBackdrop.addEventListener('click', function (e) { if (e.target === pairBackdrop) pairBackdrop.hidden = true; });

  /* ============ Clear DTC modal ============ */
  var dtcBackdrop = document.getElementById('dtcBackdrop');
  var btnClearDtc = document.getElementById('btnClearDtc');
  var dtcClose = document.getElementById('dtcClose');
  var dtcCancel = document.getElementById('dtcCancel');
  var dtcConfirm = document.getElementById('dtcConfirm');
  var dtcCountLabel = document.getElementById('dtcCountLabel');
  var alertCount = document.getElementById('alertCount');
  var alertList = document.getElementById('alertList');
  var alertEmpty = document.getElementById('alertEmpty');

  var ALERTS = [
    { sev: 'aviso', code: 'P0300', desc: 'Fallo de encendido detectado (cilindro aleatorio)', mins: 2 },
    { sev: 'aviso', code: 'P0171', desc: 'Sistema demasiado pobre — Banco 1', mins: 14 },
    { sev: 'critico', code: 'P0420', desc: 'Eficiencia del catalizador bajo el umbral — Banco 1', mins: 41 },
    { sev: 'info', code: 'P0128', desc: 'Termostato de refrigerante — no alcanza temperatura', mins: 96 }
  ];

  function timeLabel(mins) {
    if (mins < 60) return 'hace ' + mins + ' min';
    var h = Math.round(mins / 60);
    return 'hace ' + h + ' h';
  }

  function renderAlerts() {
    alertList.innerHTML = '';
    if (ALERTS.length === 0) {
      alertEmpty.hidden = false;
      alertList.hidden = true;
    } else {
      alertEmpty.hidden = true;
      alertList.hidden = false;
      ALERTS.forEach(function (a) {
        var li = document.createElement('li');
        li.className = 'alert-row';
        li.innerHTML =
          '<span class="sev ' + a.sev + '"></span>' +
          '<span class="alert-body">' +
            '<span class="alert-top"><span class="alert-code">' + a.code + '</span><span class="alert-time">' + timeLabel(a.mins) + '</span></span>' +
            '<span class="alert-desc">' + a.desc + '</span>' +
          '</span>';
        alertList.appendChild(li);
      });
    }
    alertCount.textContent = ALERTS.length;
    dtcCountLabel.textContent = ALERTS.length > 0 ? ALERTS.length + ' código' + (ALERTS.length === 1 ? '' : 's') + ' activo' + (ALERTS.length === 1 ? '' : 's') : 'Sin códigos activos';
  }
  renderAlerts();

  btnClearDtc.addEventListener('click', function () { dtcBackdrop.hidden = false; });
  dtcClose.addEventListener('click', function () { dtcBackdrop.hidden = true; });
  dtcCancel.addEventListener('click', function () { dtcBackdrop.hidden = true; });
  dtcBackdrop.addEventListener('click', function (e) { if (e.target === dtcBackdrop) dtcBackdrop.hidden = true; });
  dtcConfirm.addEventListener('click', function () {
    ALERTS = [];
    renderAlerts();
    dtcBackdrop.hidden = true;
    toast('Códigos DTC borrados. Testigo de motor (MIL) apagado.');
  });

  /* ============ Health cards (battery / coolant, hero) ============ */
  var battValue = document.getElementById('battValue');
  var battBar = document.getElementById('battBar');
  var battStatus = document.getElementById('battStatus');
  var coolValue = document.getElementById('coolValue');
  var coolBar = document.getElementById('coolBar');
  var coolStatus = document.getElementById('coolStatus');

  var batt = 12.6, cool = 91;

  function setStatus(el, state, label) {
    el.classList.remove('ok', 'warn', 'danger');
    el.classList.add(state);
    el.textContent = label;
  }

  function tickHealth() {
    batt += (Math.random() - 0.5) * 0.05;
    batt = Math.max(11.6, Math.min(13.0, batt));
    cool += (Math.random() - 0.5) * 0.6;
    cool = Math.max(84, Math.min(104, cool));

    battValue.innerHTML = batt.toFixed(1) + '<span class="unit">V</span>';
    battBar.style.width = Math.min(100, ((batt - 10) / 4) * 100) + '%';
    if (batt < 12.0) setStatus(battStatus, 'danger', 'Bajo');
    else if (batt < 12.3) setStatus(battStatus, 'warn', 'Vigilar');
    else setStatus(battStatus, 'ok', 'Óptimo');

    coolValue.innerHTML = Math.round(cool) + '<span class="unit">°C</span>';
    coolBar.style.width = Math.min(100, (cool / 120) * 100) + '%';
    if (cool > 100) setStatus(coolStatus, 'danger', 'Alto');
    else if (cool > 96) setStatus(coolStatus, 'warn', 'Elevado');
    else setStatus(coolStatus, 'ok', 'Normal');
  }

  /* ============ Telemetry widget system ============ */
  var RC = window.RevlinkCatalog;
  var CATALOG = RC.CATALOG;
  var computeState = RC.computeState;
  var formatValue = RC.formatValue;
  var STATE_VAR = RC.STATE_VAR;
  var CIRC = RC.CIRC;

  var MAX_WIDGETS = RC.MAX_WIDGETS;
  function savePinned() { RC.savePinned(pinned); }

  var pinned = RC.loadPinned();
  var widgetsGrid = document.getElementById('widgetsGrid');
  var widgetRefs = {};

  var simulator = RC.createSimulator();
  var values = simulator.values;
  var history = simulator.history;

  function buildWidgetCard(key) {
    var cfg = CATALOG[key];
    var card = document.createElement('article');
    card.className = 'panel widget-card';
    card.setAttribute('data-widget', key);
    card.setAttribute('data-od-id', 'widget-' + key);

    if (cfg.kind === 'line') {
      card.innerHTML =
        '<div class="panel-head">' +
          '<h3>' + cfg.label + '</h3>' +
          '<span class="widget-value mono"><b>0</b><small>' + cfg.unit + '</small></span>' +
        '</div>' +
        '<canvas class="widget-canvas"></canvas>';
      var canvas = card.querySelector('canvas');
      widgetRefs[key] = { valueEl: card.querySelector('.widget-value b'), canvas: canvas, ctx: canvas.getContext('2d') };
    } else {
      card.innerHTML =
        '<div class="panel-head"><h3>' + cfg.label + '</h3></div>' +
        '<div class="gauge-wrap small">' +
          '<svg viewBox="0 0 200 200" class="gauge" aria-hidden="true">' +
            '<circle cx="100" cy="100" r="82" class="gauge-track"/>' +
            '<circle cx="100" cy="100" r="82" class="gauge-fill"/>' +
          '</svg>' +
          '<div class="gauge-center">' +
            '<span class="gauge-value mono">0.0</span>' +
            '<span class="gauge-unit">' + cfg.unit.toUpperCase() + '</span>' +
            '<span class="gauge-status">—</span>' +
          '</div>' +
        '</div>';
      widgetRefs[key] = {
        valueEl: card.querySelector('.gauge-value'),
        fillEl: card.querySelector('.gauge-fill'),
        statusEl: card.querySelector('.gauge-status')
      };
    }
    return card;
  }

  function buildEmptySlot() {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'widget-card widget-empty';
    btn.setAttribute('data-od-id', 'widget-empty-slot');
    btn.innerHTML =
      '<svg width="20" height="20" viewBox="0 0 24 24" fill="none"><path d="M12 5V19M5 12H19" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>' +
      '<span>Añadir telemetría</span>';
    btn.addEventListener('click', function () { openTlmModal('add'); });
    return btn;
  }

  function renderWidgetsGrid() {
    widgetsGrid.innerHTML = '';
    widgetRefs = {};
    pinned.forEach(function (key) { widgetsGrid.appendChild(buildWidgetCard(key)); });
    for (var i = pinned.length; i < MAX_WIDGETS; i++) widgetsGrid.appendChild(buildEmptySlot());
    resizeLineCanvases();
    drawAllWidgets();
  }

  function resizeLineCanvases() {
    pinned.forEach(function (key) {
      var cfg = CATALOG[key];
      var ref = widgetRefs[key];
      if (!ref || cfg.kind !== 'line') return;
      var rect = ref.canvas.getBoundingClientRect();
      var dpr = window.devicePixelRatio || 1;
      ref.canvas.width = rect.width * dpr;
      ref.canvas.height = rect.height * dpr;
      ref.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    });
  }

  function drawLineWidget(key) {
    var cfg = CATALOG[key];
    var ref = widgetRefs[key];
    if (!ref) return;
    var w = ref.canvas.clientWidth, h = ref.canvas.clientHeight;
    var ctx = ref.ctx;
    var data = history[key];
    ctx.clearRect(0, 0, w, h);

    var padL = 4, padR = 4, padT = 8, padB = 8;
    var plotW = w - padL - padR, plotH = h - padT - padB;

    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    for (var g = 1; g < 4; g++) {
      var y = padT + (plotH / 4) * g;
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(w - padR, y); ctx.stroke();
    }

    ctx.beginPath();
    for (var i = 0; i < data.length; i++) {
      var x = padL + (i / (data.length - 1)) * plotW;
      var yy = padT + plotH - (data[i] / cfg.max) * plotH;
      if (i === 0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
    }
    ctx.strokeStyle = cfg.lineColor;
    ctx.lineWidth = 2.2;
    ctx.lineJoin = 'round';
    ctx.stroke();

    ctx.lineTo(padL + plotW, padT + plotH);
    ctx.lineTo(padL, padT + plotH);
    ctx.closePath();
    ctx.fillStyle = cfg.lineColor.slice(0, -1) + ' / 8%)';
    ctx.fill();

    ref.valueEl.textContent = formatValue(cfg, values[key]);
  }

  function drawGaugeWidget(key) {
    var cfg = CATALOG[key];
    var ref = widgetRefs[key];
    if (!ref) return;
    var value = values[key];
    var ratio = Math.max(0, Math.min(1, value / cfg.max));
    ref.fillEl.style.strokeDashoffset = CIRC * (1 - ratio);
    ref.valueEl.textContent = formatValue(cfg, value);
    var st = computeState(cfg, value);
    var cssVar = 'var(' + STATE_VAR[st.state] + ')';
    ref.fillEl.style.stroke = st.state === 'ok' ? 'var(--accent)' : cssVar;
    ref.statusEl.textContent = st.text;
    ref.statusEl.style.color = cssVar;
  }

  function drawAllWidgets() {
    pinned.forEach(function (key) {
      if (CATALOG[key].kind === 'line') drawLineWidget(key);
      else drawGaugeWidget(key);
    });
  }

  function tickSimulation() {
    simulator.tick();
    drawAllWidgets();
  }

  /* ============ Add / remove / modify telemetry ============ */
  var tlmBackdrop = document.getElementById('tlmBackdrop');
  var tlmTitle = document.getElementById('tlmTitle');
  var tlmSub = document.getElementById('tlmSub');
  var tlmBody = document.getElementById('tlmBody');
  var tlmClose = document.getElementById('tlmClose');
  var btnAddTelemetry = document.getElementById('btnAddTelemetry');
  var btnRemoveTelemetry = document.getElementById('btnRemoveTelemetry');
  var btnEditTelemetry = document.getElementById('btnEditTelemetry');
  var tlmMode = 'add';

  function availableKeys() {
    return Object.keys(CATALOG).filter(function (k) { return pinned.indexOf(k) === -1; });
  }

  function openTlmModal(mode) {
    tlmMode = mode;
    tlmBackdrop.hidden = false;
    renderTlmBody();
  }

  function renderTlmBody() {
    tlmBody.innerHTML = '';
    if (tlmMode === 'add') {
      tlmTitle.textContent = 'Añadir telemetría';
      var avail = availableKeys();
      if (pinned.length >= MAX_WIDGETS) {
        tlmSub.textContent = 'Límite de 3 telemetrías alcanzado. Quita una para poder añadir otra.';
      } else if (avail.length === 0) {
        tlmSub.textContent = 'Ya tienes ancladas todas las telemetrías disponibles.';
      } else {
        tlmSub.textContent = 'Elige qué telemetría anclar a la pantalla principal (' + pinned.length + '/' + MAX_WIDGETS + ').';
        avail.forEach(function (key) {
          var cfg = CATALOG[key];
          var li = document.createElement('li');
          li.className = 'tlm-option-row';
          li.innerHTML =
            '<span><b>' + cfg.label + '</b><br><span class="tlm-option-meta">' + cfg.category + ' · ' + (cfg.kind === 'line' ? 'Gráfica en tiempo real' : 'Indicador circular') + ' · ' + cfg.unit + '</span></span>' +
            '<button type="button" data-key="' + key + '">Añadir</button>';
          tlmBody.appendChild(li);
        });
      }
    } else if (tlmMode === 'remove') {
      tlmTitle.textContent = 'Quitar telemetría';
      if (pinned.length === 0) {
        tlmSub.textContent = 'No hay telemetrías ancladas todavía.';
      } else {
        tlmSub.textContent = 'Elige qué telemetría quitar de la pantalla principal.';
        pinned.forEach(function (key) {
          var cfg = CATALOG[key];
          var li = document.createElement('li');
          li.className = 'tlm-option-row';
          li.innerHTML =
            '<span><b>' + cfg.label + '</b><br><span class="tlm-option-meta">' + cfg.category + ' · ' + (cfg.kind === 'line' ? 'Gráfica en tiempo real' : 'Indicador circular') + ' · ' + cfg.unit + '</span></span>' +
            '<button type="button" class="danger" data-key="' + key + '">Quitar</button>';
          tlmBody.appendChild(li);
        });
      }
    } else {
      tlmTitle.textContent = 'Modificar telemetría';
      if (pinned.length === 0) {
        tlmSub.textContent = 'No hay telemetrías ancladas para modificar.';
      } else {
        tlmSub.textContent = 'Cambia cualquiera de tus telemetrías ancladas por otra del catálogo.';
        pinned.forEach(function (key, idx) {
          var cfg = CATALOG[key];
          var options = [key].concat(availableKeys());
          var li = document.createElement('li');
          li.className = 'tlm-option-row';
          var selectHtml = '<select class="tlm-select" data-idx="' + idx + '">';
          options.forEach(function (optKey) {
            selectHtml += '<option value="' + optKey + '"' + (optKey === key ? ' selected' : '') + '>' + CATALOG[optKey].label + '</option>';
          });
          selectHtml += '</select>';
          li.innerHTML =
            '<span><b>' + cfg.label + '</b><br><span class="tlm-option-meta">Actualmente en la ranura ' + (idx + 1) + '</span></span>' +
            selectHtml +
            '<button type="button" data-apply-idx="' + idx + '">Aplicar</button>';
          tlmBody.appendChild(li);
        });
      }
    }
  }

  tlmBody.addEventListener('click', function (e) {
    var addBtn = e.target.closest('button[data-key]');
    var applyBtn = e.target.closest('button[data-apply-idx]');

    if (addBtn && tlmMode === 'add') {
      var key = addBtn.getAttribute('data-key');
      if (pinned.length < MAX_WIDGETS && pinned.indexOf(key) === -1) {
        pinned.push(key);
        savePinned();
        renderWidgetsGrid();
        toast(CATALOG[key].label + ' anclada a la pantalla principal.');
        renderTlmBody();
      }
    } else if (addBtn && tlmMode === 'remove') {
      var rkey = addBtn.getAttribute('data-key');
      var pos = pinned.indexOf(rkey);
      if (pos !== -1) {
        pinned.splice(pos, 1);
        savePinned();
        renderWidgetsGrid();
        toast(CATALOG[rkey].label + ' quitada de la pantalla principal.');
        renderTlmBody();
      }
    } else if (applyBtn) {
      var idx = parseInt(applyBtn.getAttribute('data-apply-idx'), 10);
      var row = applyBtn.closest('.tlm-option-row');
      var select = row.querySelector('.tlm-select');
      var newKey = select.value;
      var oldKey = pinned[idx];
      if (newKey !== oldKey) {
        pinned[idx] = newKey;
        savePinned();
        renderWidgetsGrid();
        toast(CATALOG[oldKey].label + ' cambiada por ' + CATALOG[newKey].label + '.');
      }
      renderTlmBody();
    }
  });

  btnAddTelemetry.addEventListener('click', function () { openTlmModal('add'); });
  btnRemoveTelemetry.addEventListener('click', function () { openTlmModal('remove'); });
  btnEditTelemetry.addEventListener('click', function () { openTlmModal('edit'); });
  tlmClose.addEventListener('click', function () { tlmBackdrop.hidden = true; });
  tlmBackdrop.addEventListener('click', function (e) { if (e.target === tlmBackdrop) tlmBackdrop.hidden = true; });

  window.addEventListener('resize', resizeLineCanvases);

  /* ============ Main loop ============ */
  renderWidgetsGrid();
  setInterval(tickSimulation, 90);
  setInterval(tickHealth, 1400);
})();
