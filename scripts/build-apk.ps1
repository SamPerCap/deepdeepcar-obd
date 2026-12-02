<#
.SYNOPSIS
  Genera el APK de Android en local (Gradle) y lo copia a dist\ con versión y commit en el nombre.
.EXAMPLE
  .\scripts\build-apk.ps1                  # APK release (firmado con la clave debug: instalable a mano, no para Play Store)
  .\scripts\build-apk.ps1 -Debug           # APK debug (necesita Metro para cargar el JS)
  .\scripts\build-apk.ps1 -Prebuild        # regenera android\ con expo prebuild --clean (tras cambiar plugins o app.json)
  .\scripts\build-apk.ps1 -Install         # además lo instala en el móvil conectado por USB (adb)
  .\scripts\build-apk.ps1 -SkipChecks      # sin type-check ni tests antes de compilar
#>
param([switch]$Debug, [switch]$Prebuild, [switch]$Install, [switch]$SkipChecks)
. "$PSScriptRoot\_common.ps1"
$sw = [Diagnostics.Stopwatch]::StartNew()
$variant = if ($Debug) { 'debug' } else { 'release' }

if (-not $SkipChecks) { & "$PSScriptRoot\check.ps1" -Fast; if ($LASTEXITCODE -ne 0) { exit 1 } }

Use-Jdk17
if ($Prebuild -or -not (Test-Path (Join-Path $Android 'gradlew.bat'))) {
  Step 'expo prebuild --platform android --clean'
  Run 'npx.cmd' @('expo', 'prebuild', '--platform', 'android', '--clean', '--no-install') $Mobile
}
Ensure-AndroidSdk

$task = if ($Debug) { 'assembleDebug' } else { 'assembleRelease' }
Step "gradlew $task (la primera vez tarda varios minutos)"
Run (Join-Path $Android 'gradlew.bat') @($task, '--console=plain') $Android

$apk = Join-Path $Android "app\build\outputs\apk\$variant\app-$variant.apk"
if (-not (Test-Path $apk)) { Fail "Gradle terminó pero no encuentro $apk" }
$version = (Get-Content (Join-Path $Mobile 'app.json') -Raw | ConvertFrom-Json).expo.version
$sha = (& git -C $Root rev-parse --short HEAD).Trim()
$dirty = if (& git -C $Root status --porcelain -- packages/mobile) { '-dirty' } else { '' }
$dist = Join-Path $Root 'dist'
New-Item -ItemType Directory -Force $dist | Out-Null
$target = Join-Path $dist "DeepDeepCar-$version-$sha$dirty-$variant.apk"
Copy-Item $apk $target -Force
Ok ("APK: $target ({0:N1} MB)" -f ((Get-Item $target).Length / 1MB))

if ($Install) {
  $devices = @(Get-Devices)
  if ($devices.Count -eq 0) { Fail 'No hay ningún móvil conectado (adb devices vacío). Activa la depuración USB.' }
  Step "Instalando en $($devices[0])"
  Run $Adb @('-s', $devices[0], 'install', '-r', $target)
  Ok 'Instalado'
}
Ok "Listo en $([int]$sw.Elapsed.TotalMinutes) min $($sw.Elapsed.Seconds) s"
