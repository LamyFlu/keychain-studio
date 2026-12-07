$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root
$cargo = Get-Command cargo -ErrorAction SilentlyContinue
if (-not $cargo) {
    $candidate = Join-Path $env:USERPROFILE '.cargo\bin\cargo.exe'
    if (Test-Path -LiteralPath $candidate) { $cargoPath = $candidate }
    else { throw 'Install Rust from https://rustup.rs before starting Block Studio.' }
} else { $cargoPath = $cargo.Source }
# The GNU linker can fail on non-ASCII output paths. Keep build products outside the workspace.
$env:CARGO_TARGET_DIR = Join-Path $env:LOCALAPPDATA 'BlockStudio\target'
& $cargoPath run -- serve
