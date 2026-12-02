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

  /* ============ Known Mode 01 PIDs (SAE J1979) ============ */
  var KNOWN = {
    0x04: { name: 'Carga calculada del motor', unit: '%' },
    0x05: { name: 'Temperatura del refrigerante', unit: '°C' },
    0x0A: { name: 'Presión de combustible', unit: 'kPa' },
    0x0B: { name: 'Presión absoluta del colector de admisión', unit: 'kPa' },
    0x0C: { name: 'Régimen del motor (RPM)', unit: 'rpm' },
    0x0D: { name: 'Velocidad del vehículo', unit: 'km/h' },
    0x0E: { name: 'Avance de encendido', unit: '°' },
    0x0F: { name: 'Temperatura del aire de admisión', unit: '°C' },
    0x10: { name: 'Caudal de aire (MAF)', unit: 'g/s' },
    0x11: { name: 'Posición del acelerador', unit: '%' },
    0x1F: { name: 'Tiempo desde el arranque del motor', unit: 's' },
    0x21: { name: 'Distancia con testigo MIL encendido', unit: 'km' },
    0x2F: { name: 'Nivel de combustible', unit: '%' },
    0x33: { name: 'Presión barométrica absoluta', unit: 'kPa' },
    0x42: { name: 'Voltaje del módulo de control', unit: 'V' },
    0x46: { name: 'Temperatura ambiente', unit: '°C' },
    0x5C: { name: 'Temperatura del aceite del motor', unit: '°C' }
  };
  var EXTRA_SUPPORTED = [0x90, 0xA6, 0xC3];
  var SUPPORTED = new Set(Object.keys(KNOWN).map(Number).concat(EXTRA_SUPPORTED));
  var BITMASK_BASES = [0x00, 0x20, 0x40, 0x60, 0x80, 0xA0, 0xC0, 0xE0];

  function hex2(n) { return n.toString(16).toUpperCase().padStart(2, '0'); }
  function randomByte() { return Math.floor(Math.random() * 256); }
  function fakeBytes(n) {
    var out = [];
    for (var i = 0; i < n; i++) out.push(hex2(randomByte()));
    return out.join(' ');
  }
  function delay(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }

  function supportedInRange(base) {
    var list = [];
    for (var p = base + 1; p <= base + 0x20; p++) {
      if (SUPPORTED.has(p)) list.push(p);
    }
    return list;
  }

  /* ============ DOM refs ============ */
  var btnScan = document.getElementById('btnScan');
  var btnScanLabel = document.getElementById('btnScanLabel');
  var btnScanSub = document.getElementById('btnScanSub');
  var btnCopy = document.getElementById('btnCopy');
  var progressWrap = document.getElementById('progressWrap');
  var progressFill = document.getElementById('progressFill');
  var progressLabel = document.getElementById('progressLabel');
  var discoveryLog = document.getElementById('discoveryLog');
  var logCountEl = document.getElementById('logCount');
  var pidTableBody = document.getElementById('pidTableBody');
  var foundCountEl = document.getElementById('foundCount');

  var running = false;
  var logLines = 0;
  var resultsFound = [];

  function clearLog() {
    discoveryLog.innerHTML = '';
    logLines = 0;
    logCountEl.textContent = '0 líneas';
  }

  function log(type, text) {
    var p = document.createElement('p');
    p.className = 'log-line log-' + type;
    p.textContent = text;
    discoveryLog.appendChild(p);
    discoveryLog.scrollTop = discoveryLog.scrollHeight;
    logLines++;
    logCountEl.textContent = logLines + ' línea' + (logLines === 1 ? '' : 's');
  }

  function clearTable() {
    pidTableBody.innerHTML = '';
    resultsFound = [];
    foundCountEl.textContent = '0 encontrados';
  }

  function addRow(codeNum, name, unit, badgeType) {
    var tr = document.createElement('tr');
    tr.innerHTML =
      '<td class="pid-code">' + hex2(codeNum) + 'h</td>' +
      '<td>' + name + '</td>' +
      '<td class="pid-unit">' + unit + '</td>' +
      '<td><span class="pid-badge ' + badgeType + '">' + (badgeType === 'meta' ? 'Bitmask' : 'Soportado') + '</span></td>';
    pidTableBody.appendChild(tr);
    resultsFound.push({ pid: hex2(codeNum) + 'h', name: name, unit: unit, kind: badgeType === 'meta' ? 'bitmask' : 'sensor' });
    foundCountEl.textContent = resultsFound.length + ' encontrado' + (resultsFound.length === 1 ? '' : 's');
  }

  function updateProgress(done, total) {
    progressFill.style.width = (total ? (done / total) * 100 : 0) + '%';
    progressLabel.textContent = done + ' / ' + total;
  }

  async function runDiscovery() {
    if (running) return;
    running = true;
    clearLog();
    clearTable();
    btnScan.disabled = true;
    btnScanLabel.textContent = 'Escaneando…';
    btnScanSub.textContent = 'Consultando la centralita';
    btnCopy.hidden = true;
    progressWrap.hidden = false;

    var plan = BITMASK_BASES.map(function (b) { return { base: b, pids: supportedInRange(b) }; });
    var totalSteps = BITMASK_BASES.length;
    plan.forEach(function (p) { totalSteps += p.pids.length; });
    var done = 0;
    updateProgress(done, totalSteps);

    for (var i = 0; i < plan.length; i++) {
      var base = plan[i].base;
      log('tx', '> TX 7DF 02 01 ' + hex2(base));
      await delay(150);
      log('rx', '< RX 7E8 06 41 ' + hex2(base) + ' ' + fakeBytes(4));
      addRow(base, 'Bitmap de soporte (' + hex2(base + 1) + 'h–' + hex2(base + 0x20) + 'h)', '—', 'meta');
      done++; updateProgress(done, totalSteps);

      var pids = plan[i].pids;
      for (var j = 0; j < pids.length; j++) {
        var pid = pids[j];
        log('tx', '> TX 7DF 02 01 ' + hex2(pid));
        await delay(70);
        var known = KNOWN[pid];
        log('rx', '< RX 7E8 0' + (known ? '4' : '2') + ' 41 ' + hex2(pid) + ' ' + fakeBytes(known ? 2 : 1));
        addRow(pid, known ? known.name : 'Específico del fabricante', known ? known.unit : '—', 'ok');
        done++; updateProgress(done, totalSteps);
      }
    }

    log('ok', '✓ Descubrimiento completo — ' + resultsFound.length + ' PIDs respondieron de ' + totalSteps + ' peticiones enviadas.');
    running = false;
    btnScan.disabled = false;
    btnScanLabel.textContent = 'Volver a escanear';
    btnScanSub.textContent = 'Escanea PIDs 00h–FFh';
    btnCopy.hidden = resultsFound.length === 0;
  }

  btnScan.addEventListener('click', runDiscovery);

  btnCopy.addEventListener('click', function () {
    var json = JSON.stringify(resultsFound, null, 2);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(json).then(
        function () { toast('Listado de PIDs copiado (' + resultsFound.length + ' filas) al portapapeles.'); },
        function () { toast('No se pudo copiar automáticamente. Selecciona el listado manualmente.'); }
      );
    } else {
      toast('El portapapeles no está disponible en este navegador.');
    }
  });
})();
