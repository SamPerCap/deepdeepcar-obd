# SPEC 0050 — Alertas en vivo (sobretemperatura, tensión, motor frío)

Estado: active (parcial: CA6-CA7 pendientes de verificación manual) · Esfuerzo estimado: S-M · Depende de: 0049 · Librería: `expo-notifications` ~0.20 (SDK 49)

## Objetivo

Avisar con una notificación local, en cualquier pantalla y con la app en primer plano, de situaciones que piden actuar ya: motor sobrecalentado, alternador que no carga o sobrecarga, motor frío revolucionado.

## Requisitos

- **RF1** `application/services/alert_engine.ts:AlertEngine` (puro). Reglas en `ALERT_RULES`, umbrales en `ALERT_THRESHOLDS`:
  - `overheat` (crítica): refrigerante ≥ 110 °C sostenido 5 s; rearma < 105 °C;
  - `lowVoltage`: < 12,0 V con rpm ≥ 500 sostenido 10 s; rearma ≥ 12,8 V;
  - `highVoltage`: > 15,2 V sostenido 10 s; rearma ≤ 14,8 V;
  - `coldHighRpm` (info): refrigerante < 50 °C y rpm > 3500 sostenido 2 s.
  - Tras disparar, no repite hasta rearmarse (histéresis) **y** pasados 5 min (enfriamiento).
- **RF2** `services/alert_notifier.ts`: permiso (Android 13+), canal `live-alerts` de importancia alta, notificación inmediata; registra cada alerta (valor y umbral). Nunca lanza.
- **RF3** `hooks/useAlertMonitor.ts:AlertMonitor` montado en `App.tsx`: solo con conexión; cada 5 s lee 05/42/0C (reutiliza `readHealthSample` excluyendo 06/07/1F) con **una toma del mutex por tick**; ticks encadenados con `setTimeout` (nunca solapados); se limpia al desconectar/desmontar.

## Criterios de aceptación

- [x] CA1 Anti-rebote: dispara al cumplir `holdMs`, no con picos.
- [x] CA2 Histéresis + enfriamiento (secuencia completa).
- [x] CA3 Tensión baja solo en marcha; motor frío revolucionado.
- [x] CA4 Propiedades: sin datos o en zona segura nunca dispara (fast-check).
- [x] CA5 Monitor: notifica una vez, no muestrea desconectado, no solapa ticks, desmontar lo para.
- [ ] CA6 Notificación real en el teléfono (permiso Android 13, canal) — **verificación manual del usuario**.
- [ ] CA7 Coste en la telemetría en vivo (3 peticiones / 5 s) aceptable en el coche — **verificación manual del usuario**.

## Fuera de alcance

Alertas con la app en segundo plano (requiere servicio en primer plano/tarea en segundo plano; BLE en background en Android es otra SPEC). Ajuste de umbrales por el usuario.

Prompt-score: Claridad 9 · Especificidad 9 · Contexto 8 · Accionabilidad 9 · Alcance 8 → **8.6/10 PASA**

## Notas de cierre (2026-11-28)

Sin plugin de `expo-notifications` en `app.json`: para notificaciones locales en Android basta la librería (sin verificar en un APK real; si el permiso no aparece, añadir `"plugins": ["expo-notifications"]` y re-`prebuild`). El monitor es siempre activo con conexión; un ajuste para apagarlo queda como mejora.
