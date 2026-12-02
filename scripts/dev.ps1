<#
.SYNOPSIS
  Levanta la app en local para probar: compila e instala la build de desarrollo en un móvil (USB) o
  emulador y arranca Metro con recarga en caliente. Sin coche: Ajustes -> Modo demo -> Simulador de ECU.
.DESCRIPTION
  No sirve Expo Go ni la web: la app usa react-native-ble-plx (módulo nativo). Por eso se usa
  `expo run:android`, que genera una build debug propia y la conecta a Metro.
  En el emulador no hay Bluetooth: solo funcionan el modo demo y el simulador (suficiente para la UI y la lógica).
.EXAMPLE
  .\scripts\dev.ps1                 # usa el móvil/emulador conectado; si no hay, arranca el primer AVD
  .\scripts\dev.ps1 -Avd Pixel_7    # arranca ese emulador
  .\scripts\dev.ps1 -MetroOnly      # solo Metro (la build ya está instalada)
#>
param([string]$Avd, [switch]$MetroOnly)
. "$PSScriptRoot\_common.ps1"

if ($MetroOnly) { Run 'npx.cmd' @('expo', 'start') $Mobile; exit 0 }

Use-Jdk17
Ensure-AndroidSdk

$devices = Get-Devices
if ($devices.Count -eq 0) {
  if (-not (Test-Path $Emulator)) { Fail 'No hay móvil conectado y no está instalado el emulador del SDK.' }
  $avds = @(& $Emulator -list-avds | Where-Object { $_ })
  $name = if ($Avd) { $Avd } elseif ($avds.Count -gt 0) { $avds[0] } else { $null }
  if (-not $name) {
    Fail @'
No hay móvil conectado ni emuladores creados. Dos opciones:
  1) Conecta el móvil por USB con la depuración USB activada.
  2) Crea un emulador en Android Studio -> Device Manager -> Create device (Pixel, imagen API 34 x86_64).
'@
  }
  Step "Arrancando el emulador $name"
  Start-Process -FilePath $Emulator -ArgumentList @('-avd', $name, '-no-snapshot-save') | Out-Null
  & $Adb wait-for-device
  do { Start-Sleep -Seconds 2; $boot = (& $Adb shell getprop sys.boot_completed 2>$null) } while ($boot -notmatch '1')
  Ok 'Emulador listo'
} else {
  Ok "Dispositivo: $($devices -join ', ')"
}

Step 'expo run:android (compila, instala y arranca Metro; Ctrl+C para salir)'
Run 'npx.cmd' @('expo', 'run:android') $Mobile
