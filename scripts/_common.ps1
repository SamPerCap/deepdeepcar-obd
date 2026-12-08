# Utilities shared by the DeepDeepCar scripts. Loaded with: . "$PSScriptRoot\_common.ps1"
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

# Runs a native command and aborts if its exit code is not 0 (PowerShell does not do it on its own).
function Run([string]$exe, [string[]]$argList, [string]$cwd = $Root) {
  Push-Location $cwd
  # Native stderr (javac notes, gradle warnings) becomes error records when the output is
  # redirected in Windows PowerShell 5.1; with 'Stop' that aborts the build. Only the exit code decides.
  $prev = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    & $exe @argList
    if ($LASTEXITCODE -ne 0) { Fail "$exe $($argList -join ' ') -> exit code $LASTEXITCODE" }
  } finally { $ErrorActionPreference = $prev; Pop-Location }
}

# Gradle 8.0.1 (RN 0.72) does not support JDK 21: forces JDK 17 if installed.
function Use-Jdk17 {
  $jdk = Get-ChildItem 'C:\Program Files\Microsoft' -Directory -Filter 'jdk-17*' -ErrorAction SilentlyContinue |
    Sort-Object Name -Descending | Select-Object -First 1
  if (-not $jdk) { $jdk = Get-ChildItem 'C:\Program Files\Eclipse Adoptium' -Directory -Filter 'jdk-17*' -ErrorAction SilentlyContinue | Select-Object -First 1 }
  if (-not $jdk) { Fail 'JDK 17 not found (Gradle 8.0.1 does not work with JDK 21). Install Microsoft OpenJDK 17.' }
  $env:JAVA_HOME = $jdk.FullName
  $env:Path = "$($jdk.FullName)\bin;$env:Path"
  Ok "JAVA_HOME = $($jdk.FullName)"
}

# Gradle needs the SDK; `expo prebuild --clean` deletes local.properties (LESSONS §38).
function Ensure-AndroidSdk {
  if (-not (Test-Path $Sdk)) { Fail "Android SDK not found at $Sdk" }
  $env:ANDROID_HOME = $Sdk
  $env:Path = "$Sdk\platform-tools;$env:Path"
  if (Test-Path $Android) {
    $props = Join-Path $Android 'local.properties'
    $line = 'sdk.dir=' + ($Sdk -replace '\\', '/')
    if (-not (Test-Path $props) -or -not (Select-String -Path $props -SimpleMatch $line -Quiet)) {
      Set-Content -Path $props -Value $line -Encoding ascii
      Ok "Recreated android\local.properties ($line)"
    }
  }
}

function Get-Devices {
  if (-not (Test-Path $Adb)) { return @() }
  @(& $Adb devices | Select-Object -Skip 1 | Where-Object { $_ -match '\tdevice$' } | ForEach-Object { ($_ -split '\t')[0] })
}
