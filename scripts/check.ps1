<#
.SYNOPSIS
  "Compilar": type-check (mobile + shared) + lint + tests de mobile con cobertura (y opcionalmente backend y bundle JS).
.EXAMPLE
  .\scripts\check.ps1              # type-check + tests mobile
  .\scripts\check.ps1 -Backend     # + tests backend
  .\scripts\check.ps1 -Bundle      # + empaqueta el JS con Metro (detecta imports rotos que Jest no ve)
  .\scripts\check.ps1 -Fast        # solo type-check
#>
param([switch]$Backend, [switch]$Bundle, [switch]$Fast)
. "$PSScriptRoot\_common.ps1"
$jest = Join-Path $Root 'node_modules\.bin\jest.cmd'
$sw = [Diagnostics.Stopwatch]::StartNew()

Step 'Type-check (tsc --noEmit en mobile y shared)'
Run 'npm.cmd' @('run', 'type-check', '--silent')
Ok 'type-check sin errores'
if ($Fast) { Ok "Listo en $([int]$sw.Elapsed.TotalSeconds) s"; exit 0 }

Step 'Lint (ESLint en mobile)'
Run 'npm.cmd' @('run', 'lint', '--silent')
Ok 'lint sin avisos'

Step 'Tests de mobile (con umbral de cobertura 80 %)'
Run $jest @('--silent', '--coverage', '--coverageReporters=text-summary') $Mobile
if ($Backend) {
  Step 'Type-check de backend (congelado)'
  Run 'npm.cmd' @('run', 'type-check:backend', '--silent')
  Step 'Tests de backend'
  Run $jest @('--silent') (Join-Path $Root 'packages\backend')
}
if ($Bundle) {
  Step 'Bundle JS de Android (expo export)'
  $out = Join-Path $env:TEMP 'ddc-bundle-check'
  Run 'npx.cmd' @('expo', 'export', '--platform', 'android', '--output-dir', $out) $Mobile
  Remove-Item -Recurse -Force $out -ErrorAction SilentlyContinue
  Ok 'bundle generado'
}
Ok "Todo en verde en $([int]$sw.Elapsed.TotalSeconds) s"
