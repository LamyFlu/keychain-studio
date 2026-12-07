# Build Keychain Studio for Windows and pack it as dist\KeychainStudio-v<version>-win-x64.zip.
# The version comes from Cargo.toml.
param([string]$NodePath)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root
$version = (Select-String -LiteralPath (Join-Path $root 'Cargo.toml') -Pattern '^version\s*=\s*"([^"]+)"' | Select-Object -First 1).Matches[0].Groups[1].Value
if (-not $version) { throw 'Cannot read version from Cargo.toml.' }
$name = "KeychainStudio-v$version"

$cargo = Get-Command cargo -ErrorAction SilentlyContinue
if ($cargo) { $cargoPath = $cargo.Source } else { $cargoPath = Join-Path $env:USERPROFILE '.cargo\bin\cargo.exe' }
if (-not (Test-Path -LiteralPath $cargoPath)) { throw 'Rust toolchain not found.' }
# The GNU linker can fail on non-ASCII paths, so build outside the workspace.
$env:CARGO_TARGET_DIR = Join-Path $env:LOCALAPPDATA 'BlockStudio\target'
$rustcPath = Join-Path (Split-Path -Parent $cargoPath) 'rustc.exe'
$toolchainRoot = & $rustcPath --print sysroot
$gnuTools = Join-Path $toolchainRoot 'lib\rustlib\x86_64-pc-windows-gnu\bin\self-contained'
if (Test-Path -LiteralPath $gnuTools) { $env:Path = "$gnuTools;$env:Path" }
$extraBinutils = Join-Path $env:LOCALAPPDATA 'BlockStudio\build-tools\mingw64\bin'
if (Test-Path -LiteralPath $extraBinutils) { $env:Path = "$extraBinutils;$env:Path" }
$gitMingw = 'C:\Program Files\Git\mingw64\bin'
if (Test-Path -LiteralPath $gitMingw) { $env:Path = "$gitMingw;$env:Path" }
& $cargoPath build --release --locked --bin keychain-desktop
if ($LASTEXITCODE -ne 0) { throw 'Rust desktop release build failed.' }

if (-not $NodePath) {
    $cached = Join-Path $env:LOCALAPPDATA 'BlockStudio\build-tools\node\node.exe'
    if (Test-Path -LiteralPath $cached) { $NodePath = $cached }
    else { $NodePath = (Get-Command node.exe -ErrorAction Stop).Source }
}
$nodeVersion = (& $NodePath --version).Trim()
if ($LASTEXITCODE -ne 0 -or $nodeVersion -notmatch '^v(2[4-9]|[3-9][0-9])\.\d+\.\d+$') {
    throw 'Packaging requires Node.js 24 or newer.'
}

$dist = Join-Path $root 'dist'
$out = Join-Path $dist $name
if (Test-Path -LiteralPath $out) { Remove-Item -LiteralPath $out -Recurse -Force }
$engine = Join-Path $out 'engine'
$runtime = Join-Path $out 'runtime'
New-Item -ItemType Directory -Path $engine,$runtime -Force | Out-Null
Invoke-WebRequest -Uri "https://raw.githubusercontent.com/nodejs/node/$nodeVersion/LICENSE" -OutFile (Join-Path $runtime 'NODE-LICENSE.txt')
Copy-Item -LiteralPath $NodePath -Destination (Join-Path $runtime 'node.exe') -Force
$source = Join-Path $root 'web\keychain'
foreach ($asset in @('native-worker.mjs','project.js','holes.js','model.js','bambu-profile.js','preview.js','fonts','vendor')) {
    Copy-Item -LiteralPath (Join-Path $source $asset) -Destination $engine -Recurse -Force
}
$exe = Join-Path $out 'KeychainStudio.exe'
Copy-Item -LiteralPath (Join-Path $env:CARGO_TARGET_DIR 'release\keychain-desktop.exe') -Destination $exe -Force
& (Join-Path $PSScriptRoot 'Embed-Icon.ps1') -Executable $exe -Icon (Join-Path $root 'assets\app.ico')
# data\ holds the autosave (created on first edit) and the project opened on first launch.
$data = Join-Path $out 'data'
New-Item -ItemType Directory -Path $data -Force | Out-Null
Copy-Item -LiteralPath (Join-Path $root 'examples\keychain-hello.json') -Destination (Join-Path $data 'default-project.json') -Force
Copy-Item -LiteralPath (Join-Path $root 'docs\KEYCHAIN-DESKTOP.md') -Destination (Join-Path $out '使用說明.md') -Force
Copy-Item -LiteralPath (Join-Path $root 'CHANGELOG.md') -Destination (Join-Path $out 'CHANGELOG.md') -Force

$zip = Join-Path $dist "$name-win-x64.zip"
if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip -Force }
# Store entry names as UTF-8 so 使用說明.md survives on any locale.
Add-Type -AssemblyName System.IO.Compression.FileSystem
[IO.Compression.ZipFile]::CreateFromDirectory($out, $zip, [IO.Compression.CompressionLevel]::Optimal, $true, [Text.Encoding]::UTF8)
$hash = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLower()
[IO.File]::WriteAllText("$zip.sha256", "$hash  $name-win-x64.zip`n")
Write-Host "完成：$zip"
