<#
.SYNOPSIS
  Runs the app locally for testing: builds and installs the development build on a phone (USB) or
  emulator and starts Metro with hot reload. Without a car: Ajustes -> Modo demo -> Simulador de ECU.
.DESCRIPTION
  Neither Expo Go nor the web works: the app uses react-native-ble-plx (a native module). That is why
  `expo run:android` is used, which generates its own debug build and connects it to Metro.
  The emulator has no Bluetooth: only demo mode and the simulator work (enough for the UI and the logic).
.EXAMPLE
  .\scripts\dev.ps1                 # uses the connected phone/emulator; if none, starts the first AVD
  .\scripts\dev.ps1 -Avd Pixel_7    # starts that emulator
  .\scripts\dev.ps1 -MetroOnly      # Metro only (the build is already installed)
#>
param([string]$Avd, [switch]$MetroOnly)
. "$PSScriptRoot\_common.ps1"

if ($MetroOnly) { Run 'npx.cmd' @('expo', 'start') $Mobile; exit 0 }

Use-Jdk17
Ensure-AndroidSdk

$devices = Get-Devices
if ($devices.Count -eq 0) {
  if (-not (Test-Path $Emulator)) { Fail 'No phone connected and the SDK emulator is not installed.' }
  $avds = @(& $Emulator -list-avds | Where-Object { $_ })
  $name = if ($Avd) { $Avd } elseif ($avds.Count -gt 0) { $avds[0] } else { $null }
  if (-not $name) {
    Fail @'
No phone connected and no emulators created. Two options:
  1) Connect the phone via USB with USB debugging enabled.
  2) Create an emulator in Android Studio -> Device Manager -> Create device (Pixel, imagen API 34 x86_64).
'@
  }
  Step "Starting emulator $name"
  Start-Process -FilePath $Emulator -ArgumentList @('-avd', $name, '-no-snapshot-save') | Out-Null
  & $Adb wait-for-device
  do { Start-Sleep -Seconds 2; $boot = (& $Adb shell getprop sys.boot_completed 2>$null) } while ($boot -notmatch '1')
  Ok 'Emulator ready'
} else {
  Ok "Device: $($devices -join ', ')"
}

Step 'expo run:android (builds, installs and starts Metro; Ctrl+C to exit)'
Run 'npx.cmd' @('expo', 'run:android') $Mobile
