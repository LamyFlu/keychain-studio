$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root
$cargo = Get-Command cargo -ErrorAction SilentlyContinue
if ($cargo) { $cargoPath = $cargo.Source } else { $cargoPath = Join-Path $env:USERPROFILE '.cargo\bin\cargo.exe' }
if (-not (Test-Path -LiteralPath $cargoPath)) { throw 'Rust toolchain not found.' }
$env:CARGO_TARGET_DIR = Join-Path $env:LOCALAPPDATA 'BlockStudio\target'
& $cargoPath build --release --locked
if ($LASTEXITCODE -ne 0) { throw 'Rust release build failed.' }
$out = Join-Path $root 'dist\KeychainStudio-web'
New-Item -ItemType Directory -Path $out -Force | Out-Null
Copy-Item -LiteralPath (Join-Path $env:CARGO_TARGET_DIR 'release\block-studio.exe') -Destination (Join-Path $out 'KeychainStudio.exe') -Force
Copy-Item -LiteralPath (Join-Path $root 'web') -Destination $out -Recurse -Force
Copy-Item -LiteralPath (Join-Path $root 'docs\KEYCHAIN.md') -Destination (Join-Path $out '使用說明.md') -Force
Write-Host "完成：$out"
