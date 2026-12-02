# DeepDeepCar

App Android de telemetría y diagnóstico de solo lectura para coches, vía OBD-II/UDS y un adaptador ELM327 Bluetooth LE (probado con Vgate iCar Pro). Descubre en el propio móvil qué PIDs/DIDs soporta la centralita, los identifica contra un catálogo offline empaquetado (SAE J1979 + entradas curadas por fabricante; el primero es VAG / Seat Ibiza 6F) y muestra los valores en vivo. Sin backend, sin cuenta, sin envío de datos a ningún servidor.

> **Aviso.** Proyecto personal sin garantía (ver [LICENSE](LICENSE)). La app es de **solo lectura**: no borra códigos de avería (modo 04) ni escribe en la centralita. Aun así, conectar cualquier dispositivo al puerto OBD es responsabilidad tuya. No manipules el móvil mientras conduces. No está afiliada a ningún fabricante; las marcas citadas pertenecen a sus titulares.

## Requisitos

- Node.js >= 20 y npm >= 10
- Para compilar el APK: JDK 17 y Android SDK (Windows: los scripts de `scripts/` lo configuran)
- Un adaptador ELM327 BLE. Sin hardware se puede usar el simulador integrado (Ajustes)

## Uso rápido

```bash
npm install
npm run test:mobile     # tests de la app
npm run type-check
npm run lint
npm run android --workspace @deepdeepcar/mobile   # expo run:android (no funciona con Expo Go: módulo BLE nativo)
```

En Windows (PowerShell): `.\scripts\check.ps1` (type-check + lint + tests) y `.\scripts\build-apk.ps1 -Prebuild` (genera el APK en `dist\`).

## Estructura

- `packages/mobile` — la app (Expo / React Native, TypeScript). Clean Architecture en `src/`: `core/` (dominio), `application/` (casos de uso), `infrastructure/` (BLE, ELM327, UDS, catálogo), `screens/` y `components/` (UI).
- `packages/shared` — tipos compartidos.
- `packages/backend` — versión anterior con servidor; congelada, solo como referencia de lógica de protocolo. No se despliega.
- `specs/` — especificaciones de cada funcionalidad. `docs/` — arquitectura, lecciones aprendidas y capturas.

## Licencia

[MIT](LICENSE).
