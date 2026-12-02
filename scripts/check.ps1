<#
.SYNOPSIS
  "Build": type-check (mobile + shared) + lint + mobile tests with coverage (and optionally backend and JS bundle).
.EXAMPLE
  .\scripts\check.ps1              # type-check + mobile tests
  .\scripts\check.ps1 -Backend     # + backend tests
  .\scripts\check.ps1 -Bundle      # + bundles the JS with Metro (detects broken imports that Jest does not see)
  .\scripts\check.ps1 -Fast        # type-check only
#>
param([switch]$Backend, [switch]$Bundle, [switch]$Fast)
. "$PSScriptRoot\_common.ps1"
$jest = Join-Path $Root 'node_modules\.bin\jest.cmd'
$sw = [Diagnostics.Stopwatch]::StartNew()

Step 'Type-check (tsc --noEmit in mobile and shared)'
Run 'npm.cmd' @('run', 'type-check', '--silent')
Ok 'type-check without errors'
if ($Fast) { Ok "Done in $([int]$sw.Elapsed.TotalSeconds) s"; exit 0 }

Step 'Lint (ESLint in mobile)'
Run 'npm.cmd' @('run', 'lint', '--silent')
Ok 'lint without warnings'

Step 'Mobile tests (with 80 % coverage threshold)'
Run $jest @('--silent', '--coverage', '--coverageReporters=text-summary') $Mobile
if ($Backend) {
  Step 'Backend type-check (frozen)'
  Run 'npm.cmd' @('run', 'type-check:backend', '--silent')
  Step 'Backend tests'
  Run $jest @('--silent') (Join-Path $Root 'packages\backend')
}
if ($Bundle) {
  Step 'Android JS bundle (expo export)'
  $out = Join-Path $env:TEMP 'ddc-bundle-check'
  Run 'npx.cmd' @('expo', 'export', '--platform', 'android', '--output-dir', $out) $Mobile
  Remove-Item -Recurse -Force $out -ErrorAction SilentlyContinue
  Ok 'bundle generated'
}
Ok "All green in $([int]$sw.Elapsed.TotalSeconds) s"
