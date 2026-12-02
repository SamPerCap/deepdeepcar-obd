<#
.SYNOPSIS
  Builds the Android APK locally (Gradle) and copies it to dist\ with version and commit in the name.
.EXAMPLE
  .\scripts\build-apk.ps1                  # release APK (signed with the debug key: installable by hand, not for Play Store)
  .\scripts\build-apk.ps1 -Debug           # debug APK (needs Metro to load the JS)
  .\scripts\build-apk.ps1 -Prebuild        # regenerates android\ with expo prebuild --clean (after changing plugins or app.json)
  .\scripts\build-apk.ps1 -Install         # also installs it on the phone connected via USB (adb)
  .\scripts\build-apk.ps1 -SkipChecks      # no type-check or tests before building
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
Step "gradlew $task (the first time takes several minutes)"
Run (Join-Path $Android 'gradlew.bat') @($task, '--console=plain') $Android

$apk = Join-Path $Android "app\build\outputs\apk\$variant\app-$variant.apk"
if (-not (Test-Path $apk)) { Fail "Gradle finished but $apk was not found" }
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
  if ($devices.Count -eq 0) { Fail 'No phone connected (adb devices is empty). Enable USB debugging.' }
  Step "Installing on $($devices[0])"
  Run $Adb @('-s', $devices[0], 'install', '-r', $target)
  Ok 'Installed'
}
Ok "Done in $([int]$sw.Elapsed.TotalMinutes) min $($sw.Elapsed.Seconds) s"
