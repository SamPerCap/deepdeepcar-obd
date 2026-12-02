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

  /* ============ Catalog + simulation ============ */
  var RC = window.RevlinkCatalog;
  var CATALOG = RC.CATALOG;
  var computeState = RC.computeState;
  var formatValue = RC.formatValue;
  var CIRC = RC.CIRC;
  var MAX_WIDGETS = RC.MAX_WIDGETS;

  var pinned = RC.loadPinned();
  function savePinned() { RC.savePinned(pinned); }

  var simulator = RC.createSimulator();
  var values = simulator.values;
  var history = simulator.history;

  var orderedKeys = [];
  RC.CATEGORY_ORDER.forEach(function (cat) {
    Object.keys(CATALOG).forEach(function (k) { if (CATALOG[k].category === cat) orderedKeys.push(k); });
  });

  var sensorList = document.getElementById('sensorList');
  var advFilters = document.getElementById('advFilters');
  var refs = {};
  var currentFilter = 'all';

  /* ============ Category filter chips ============ */
  function renderFilters() {
    advFilters.innerHTML = '';
    var cats = ['all'].concat(RC.CATEGORY_ORDER);
    cats.forEach(function (cat) {
      var chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'filter-chip' + (cat === currentFilter ? ' active' : '');
      chip.textContent = cat === 'all' ? 'Todos' : cat;
      chip.setAttribute('data-od-id', 'filter-' + (cat === 'all' ? 'all' : cat.toLowerCase()));
      chip.addEventListener('click', function () {
        currentFilter = cat;
        renderFilters();
        applyFilter();
      });
      advFilters.appendChild(chip);
    });
  }

  function applyFilter() {
    orderedKeys.forEach(function (key) {
      var row = refs[key].row;
      var show = currentFilter === 'all' || CATALOG[key].category === currentFilter;
      row.style.display = show ? '' : 'none';
    });
  }

  /* ============ Sensor rows ============ */
  function pinButtonState(key) {
    var isPinned = pinned.indexOf(key) !== -1;
    if (isPinned) return { label: 'Anclado ✓', disabled: false, cls: 'pinned' };
    if (pinned.length >= MAX_WIDGETS) return { label: 'Límite alcanzado', disabled: true, cls: '' };
    return { label: 'Anclar a inicio', disabled: false, cls: '' };
  }

  function updatePinButton(key) {
    var st = pinButtonState(key);
    var btn = refs[key].pinBtn;
    btn.textContent = st.label;
    btn.disabled = st.disabled;
    btn.className = 'sensor-pin-btn' + (st.cls ? ' ' + st.cls : '');
    btn.title = st.disabled ? 'Quita una telemetría de la pantalla principal para anclar otra.' : '';
  }

  function updateAllPinButtons() {
    orderedKeys.forEach(function (key) { updatePinButton(key); });
  }

  function togglePin(key) {
    var pos = pinned.indexOf(key);
    if (pos !== -1) {
      pinned.splice(pos, 1);
      savePinned();
      toast(CATALOG[key].label + ' quitada de la pantalla principal.');
      updateAllPinButtons();
    } else if (pinned.length < MAX_WIDGETS) {
      pinned.push(key);
      savePinned();
      toast(CATALOG[key].label + ' anclada a la pantalla principal.');
      updateAllPinButtons();
    } else {
      toast('Límite de 3 telemetrías en la pantalla principal. Quita una primero.');
    }
  }

  function buildSensorRow(key) {
    var cfg = CATALOG[key];
    var row = document.createElement('article');
    row.className = 'sensor-row';
    row.setAttribute('data-category', cfg.category);
    row.setAttribute('data-od-id', 'sensor-' + key);

    var vizHtml = cfg.kind === 'line'
      ? '<canvas class="sensor-canvas"></canvas>' +
        '<button type="button" class="sensor-expand-btn" data-od-id="expand-' + key + '" aria-label="Ampliar gráfica de ' + cfg.label + '">' +
          '<svg width="12" height="12" viewBox="0 0 24 24" fill="none"><path d="M9 4H4V9M15 4H20V9M9 20H4V15M15 20H20V15" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
        '</button>'
      : '<svg viewBox="0 0 200 200" class="sensor-gauge" aria-hidden="true">' +
          '<circle cx="100" cy="100" r="82" class="gauge-track"/>' +
          '<circle cx="100" cy="100" r="82" class="gauge-fill"/>' +
        '</svg>';

    row.innerHTML =
      '<div class="sensor-info">' +
        '<span class="sensor-category-tag">' + cfg.category + '</span>' +
        '<h3>' + cfg.label + '</h3>' +
      '</div>' +
      '<div class="sensor-viz">' + vizHtml + '</div>' +
      '<div class="sensor-value">' +
        '<span class="sensor-value-num mono">0</span><small>' + cfg.unit + '</small>' +
        '<span class="sensor-status">—</span>' +
      '</div>' +
      '<button type="button" class="sensor-pin-btn" data-od-id="pin-' + key + '">Anclar a inicio</button>';

    sensorList.appendChild(row);

    var ref = { row: row, pinBtn: row.querySelector('.sensor-pin-btn') };
    if (cfg.kind === 'line') {
      var canvas = row.querySelector('canvas');
      ref.canvas = canvas;
      ref.ctx = canvas.getContext('2d');
      ref.valueEl = row.querySelector('.sensor-value-num');
      var expandBtn = row.querySelector('.sensor-expand-btn');
      expandBtn.addEventListener('click', function () { openChartModal(key); });
    } else {
      ref.fillEl = row.querySelector('.gauge-fill');
      ref.valueEl = row.querySelector('.sensor-value-num');
      ref.statusEl = row.querySelector('.sensor-status');
    }
    ref.pinBtn.addEventListener('click', function () { togglePin(key); });
    refs[key] = ref;
  }

  function renderSensorList() {
    sensorList.innerHTML = '';
    refs = {};
    orderedKeys.forEach(buildSensorRow);
    resizeCanvases();
    updateAllPinButtons();
    drawAll();
  }

  function resizeCanvases() {
    orderedKeys.forEach(function (key) {
      var cfg = CATALOG[key];
      var ref = refs[key];
      if (cfg.kind !== 'line') return;
      var rect = ref.canvas.getBoundingClientRect();
      var dpr = window.devicePixelRatio || 1;
      ref.canvas.width = rect.width * dpr;
      ref.canvas.height = rect.height * dpr;
      ref.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    });
  }

  function drawLineSensor(key) {
    var cfg = CATALOG[key];
    var ref = refs[key];
    var w = ref.canvas.clientWidth, h = ref.canvas.clientHeight;
    var ctx = ref.ctx;
    var data = history[key];
    ctx.clearRect(0, 0, w, h);

    var padL = 2, padR = 2, padT = 4, padB = 4;
    var plotW = w - padL - padR, plotH = h - padT - padB;

    ctx.beginPath();
    for (var i = 0; i < data.length; i++) {
      var x = padL + (i / (data.length - 1)) * plotW;
      var yy = padT + plotH - (data[i] / cfg.max) * plotH;
      if (i === 0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
    }
    ctx.strokeStyle = cfg.lineColor;
    ctx.lineWidth = 1.8;
    ctx.lineJoin = 'round';
    ctx.stroke();

    ref.valueEl.textContent = formatValue(cfg, values[key]);
  }

  function drawGaugeSensor(key) {
    var cfg = CATALOG[key];
    var ref = refs[key];
    var value = values[key];
    var ratio = Math.max(0, Math.min(1, value / cfg.max));
    ref.fillEl.style.strokeDashoffset = CIRC * (1 - ratio);
    ref.valueEl.textContent = formatValue(cfg, value);
    var st = computeState(cfg, value);
    var cssVar = st.state === 'ok' ? 'var(--accent)' : 'var(' + RC.STATE_VAR[st.state] + ')';
    ref.fillEl.style.stroke = cssVar;
    ref.statusEl.textContent = st.text;
    ref.statusEl.style.color = st.state === 'ok' ? 'var(--success)' : cssVar;
  }

  function drawAll() {
    orderedKeys.forEach(function (key) {
      if (CATALOG[key].kind === 'line') drawLineSensor(key); else drawGaugeSensor(key);
    });
  }

  /* ============ Expanded chart modal ============ */
  var chartBackdrop = document.getElementById('chartBackdrop');
  var chartTitle = document.getElementById('chartTitle');
  var chartSub = document.getElementById('chartSub');
  var chartYAxis = document.getElementById('chartYAxis');
  var chartXAxis = document.getElementById('chartXAxis');
  var chartClose = document.getElementById('chartClose');
  var chartCanvasBig = document.getElementById('chartCanvasBig');
  var chartCtxBig = chartCanvasBig.getContext('2d');
  var expandedKey = null;

  var TICK_MS = 90;
  var SPAN_S = (RC.HISTORY_LEN * TICK_MS) / 1000;

  function renderYAxis(cfg) {
    chartYAxis.innerHTML = '';
    for (var i = 4; i >= 0; i--) {
      var v = (cfg.max * i) / 4;
      var span = document.createElement('span');
      span.textContent = formatValue(cfg, v) + ' ' + cfg.unit;
      chartYAxis.appendChild(span);
    }
  }

  function renderXAxis() {
    chartXAxis.innerHTML = '';
    var steps = 4;
    for (var i = 0; i <= steps; i++) {
      var secondsAgo = SPAN_S - (SPAN_S * i) / steps;
      var span = document.createElement('span');
      span.textContent = i === steps ? 'Ahora' : '-' + secondsAgo.toFixed(0) + ' s';
      chartXAxis.appendChild(span);
    }
  }

  function resizeBigCanvas() {
    var rect = chartCanvasBig.getBoundingClientRect();
    var dpr = window.devicePixelRatio || 1;
    chartCanvasBig.width = rect.width * dpr;
    chartCanvasBig.height = rect.height * dpr;
    chartCtxBig.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function drawBigChart(key) {
    var cfg = CATALOG[key];
    var w = chartCanvasBig.clientWidth, h = chartCanvasBig.clientHeight;
    var ctx = chartCtxBig;
    var data = history[key];
    ctx.clearRect(0, 0, w, h);

    var padL = 4, padR = 4, padT = 6, padB = 6;
    var plotW = w - padL - padR, plotH = h - padT - padB;

    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.lineWidth = 1;
    for (var g = 0; g <= 4; g++) {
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
    ctx.lineWidth = 2.4;
    ctx.lineJoin = 'round';
    ctx.stroke();

    ctx.lineTo(padL + plotW, padT + plotH);
    ctx.lineTo(padL, padT + plotH);
    ctx.closePath();
    ctx.fillStyle = cfg.lineColor.slice(0, -1) + ' / 10%)';
    ctx.fill();
  }

  function openChartModal(key) {
    var cfg = CATALOG[key];
    expandedKey = key;
    chartTitle.textContent = cfg.label;
    chartSub.textContent = 'Escala: 0–' + formatValue(cfg, cfg.max) + ' ' + cfg.unit + ' · últimos ' + SPAN_S.toFixed(0) + ' s en vivo';
    renderYAxis(cfg);
    renderXAxis();
    chartBackdrop.hidden = false;
    resizeBigCanvas();
    drawBigChart(key);
  }

  function closeChartModal() {
    chartBackdrop.hidden = true;
    expandedKey = null;
  }

  chartClose.addEventListener('click', closeChartModal);
  chartBackdrop.addEventListener('click', function (e) { if (e.target === chartBackdrop) closeChartModal(); });
  window.addEventListener('resize', function () { if (expandedKey) resizeBigCanvas(); });

  window.addEventListener('resize', resizeCanvases);

  renderFilters();
  renderSensorList();
  setInterval(function () {
    simulator.tick();
    drawAll();
    if (expandedKey) drawBigChart(expandedKey);
  }, 90);
})();
