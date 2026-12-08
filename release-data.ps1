# Data-only release for MOGUGI: ships new game data without a new exe.
#
# Rebuilds bin/gamedata/ (front build runs build-data), zips it to
# dist/mogugi-data_<source>-b<N>.zip and signs a data-only update.json
# on top of the live feed. Nothing is uploaded or tagged here.
#
# Usage:
#   .\release-data.ps1
#   .\release-data.ps1 -Base <feed url or file>   # default: the live feed

param(
    [string]$Base = "https://cdn.elden-mogu.com/mogugi/update.json"
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path "update-sign.key")) {
    Write-Host "update-sign.key not found in the repo root (the update feed signing seed)." -ForegroundColor Red
    exit 1
}

Write-Host "[1/3] Frontend build (writes bin/gamedata)" -ForegroundColor Yellow
Push-Location front
try {
    $prevPref = $ErrorActionPreference
    $ErrorActionPreference = "Continue"   # vite writes warnings to stderr
    & npm install 2>&1 | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "npm install failed" }
    & npm run build 2>&1 | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "frontend build failed" }
    $ErrorActionPreference = $prevPref
} catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
    exit 1
} finally {
    $ErrorActionPreference = "Stop"
    Pop-Location
}

$gameDataDir = "bin/gamedata"
$manifestPath = "$gameDataDir/manifest.json"
if (-not (Test-Path $manifestPath)) { Write-Host "missing $manifestPath" -ForegroundColor Red; exit 1 }
$manifest = Get-Content $manifestPath -Raw | ConvertFrom-Json
$source = "$($manifest.source)"
$build = "$($manifest.buildVersion)"
if ($source -notmatch '^[\w.-]+$' -or $build -notmatch '^\d+$') {
    Write-Host "manifest.json has an unusable source '$source' or buildVersion '$build'" -ForegroundColor Red
    exit 1
}
$name = "$source-b$build"

# Same size + sha256 check as release.ps1; updatefeed build repeats it.
foreach ($mf in @($manifest.files)) {
    $fp = Join-Path $gameDataDir $mf.name
    if (-not (Test-Path $fp)) { Write-Host "manifest.json lists $($mf.name) but it is missing" -ForegroundColor Red; exit 1 }
    $hash = (Get-FileHash -Algorithm SHA256 $fp).Hash.ToLower()
    if ((Get-Item $fp).Length -ne $mf.size -or $hash -ne "$($mf.sha256)".ToLower()) {
        Write-Host "$($mf.name) does not match manifest.json" -ForegroundColor Red; exit 1
    }
}

Write-Host "`n[2/3] Packaging mogugi-data_$name.zip" -ForegroundColor Yellow
$distDir = "dist"
if (-not (Test-Path $distDir)) { New-Item -ItemType Directory -Path $distDir | Out-Null }
$zip = "$distDir/mogugi-data_$name.zip"
if (Test-Path $zip) { Remove-Item $zip -Force }
# Files at the zip root; the CI verifier accepts both layouts.
Compress-Archive -Path (Join-Path $gameDataDir "*") -DestinationPath $zip -CompressionLevel Optimal
Write-Host "Packaged $zip" -ForegroundColor Green

Write-Host "`n[3/3] Signing data-only update.json on top of $Base" -ForegroundColor Yellow
$feedFile = "$distDir/update.json"
go run ./cmd/updatefeed build --data-only --base $Base --gamedata $gameDataDir --out $feedFile
if ($LASTEXITCODE -ne 0) { Write-Host "update feed signing failed" -ForegroundColor Red; exit 1 }
Write-Host "Signed $feedFile" -ForegroundColor Green

Write-Host "`n=== Data release $name ready ===" -ForegroundColor Green
Write-Host "Next steps (manual):" -ForegroundColor Cyan
Write-Host "  gh release create data-$name $zip $feedFile --title `"遊戲資料 $source`" --notes `"遊戲資料更新至 $source。`"" -ForegroundColor Gray
