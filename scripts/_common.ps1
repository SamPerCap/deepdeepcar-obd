# Utilidades compartidas por los scripts de DeepDeepCar. Se carga con: . "$PSScriptRoot\_common.ps1"
$ErrorActionPreference = 'Stop'

$Root = Split-Path -Parent $PSScriptRoot
$Mobile = Join-Path $Root 'packages\mobile'
$Android = Join-Path $Mobile 'android'
$Sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { Join-Path $env:LOCALAPPDATA 'Android\Sdk' }
$Adb = Join-Path $Sdk 'platform-tools\adb.exe'
$Emulator = Join-Path $Sdk 'emulator\emulator.exe'

function Step([string]$msg) { Write-Host "`n==> $msg" -ForegroundColor Cyan }
function Ok([string]$msg) { Write-Host "OK  $msg" -ForegroundColor Green }
function Fail([string]$msg) { Write-Host "ERROR  $msg" -ForegroundColor Red; exit 1 }

# Ejecuta un comando nativo y aborta si su código de salida no es 0 (PowerShell no lo hace solo).
function Run([string]$exe, [string[]]$argList, [string]$cwd = $Root) {
  Push-Location $cwd
  try {
    & $exe @argList
    if ($LASTEXITCODE -ne 0) { Fail "$exe $($argList -join ' ') -> código $LASTEXITCODE" }
  } finally { Pop-Location }
}

# Gradle 8.0.1 (RN 0.72) no soporta JDK 21: fuerza JDK 17 si está instalado.
function Use-Jdk17 {
  $jdk = Get-ChildItem 'C:\Program Files\Microsoft' -Directory -Filter 'jdk-17*' -ErrorAction SilentlyContinue |
    Sort-Object Name -Descending | Select-Object -First 1
  if (-not $jdk) { $jdk = Get-ChildItem 'C:\Program Files\Eclipse Adoptium' -Directory -Filter 'jdk-17*' -ErrorAction SilentlyContinue | Select-Object -First 1 }
  if (-not $jdk) { Fail 'No encuentro un JDK 17 (Gradle 8.0.1 no funciona con JDK 21). Instala Microsoft OpenJDK 17.' }
  $env:JAVA_HOME = $jdk.FullName
  $env:Path = "$($jdk.FullName)\bin;$env:Path"
  Ok "JAVA_HOME = $($jdk.FullName)"
}

# Gradle necesita el SDK; `expo prebuild --clean` borra local.properties (LESSONS §38).
function Ensure-AndroidSdk {
  if (-not (Test-Path $Sdk)) { Fail "No existe el Android SDK en $Sdk" }
  $env:ANDROID_HOME = $Sdk
  $env:Path = "$Sdk\platform-tools;$env:Path"
  if (Test-Path $Android) {
    $props = Join-Path $Android 'local.properties'
    $line = 'sdk.dir=' + ($Sdk -replace '\\', '/')
    if (-not (Test-Path $props) -or -not (Select-String -Path $props -SimpleMatch $line -Quiet)) {
      Set-Content -Path $props -Value $line -Encoding ascii
      Ok "Recreado android\local.properties ($line)"
    }
  }
}

function Get-Devices {
  if (-not (Test-Path $Adb)) { return @() }
  @(& $Adb devices | Select-Object -Skip 1 | Where-Object { $_ -match '\tdevice$' } | ForEach-Object { ($_ -split '\t')[0] })
}
