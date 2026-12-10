# Dev build script — fast iterate-and-test loop.
#
# Builds the frontend, copies it into internal/app/static/ for go:embed,
# and builds the backend into bin/mogugi.exe.
#
# Does NOT touch version files or produce dist/ artifacts; for that, use
# release.ps1.
#
# Usage:
#   .\build.ps1                # full rebuild (frontend + backend)
#   .\build.ps1 -BackendOnly   # skip frontend build (Go-only changes)
#   .\build.ps1 -FrontendOnly  # skip Go build (front-only changes)
#   .\build.ps1 -Install       # run `npm install` before building
#   .\build.ps1 -Test          # also run the Go tests and build cmd/dilmetertest
#   .\build.ps1 -Replay        # also build cmd/mogugireplay

param(
    [switch]$BackendOnly,
    [switch]$FrontendOnly,
    [switch]$Install,
    [switch]$Test,
    [switch]$Replay
)

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

Write-Host "=== Build ===" -ForegroundColor Cyan

# ── Icons ───────────────────────────────────────────────────────────────────
# Non-fatal here: a dev build must not be hostage to icon tooling. release.ps1
# runs the same script fatally, since a real release must carry the icon.
Write-Host "`n[icons] building..." -ForegroundColor Yellow
try {
    & (Join-Path $PSScriptRoot 'tools/build-icons.ps1')
} catch {
    Write-Host "icon build failed, continuing without a fresh icon: $($_.Exception.Message)" -ForegroundColor Yellow
}

# ── Frontend ────────────────────────────────────────────────────────────────
if (-not $BackendOnly) {
    Write-Host "`n[frontend] building..." -ForegroundColor Yellow
    Push-Location front

    # npm/vite write progress + warnings to stderr even on success;
    # downgrade to non-fatal so PowerShell doesn't terminate the script.
    $prevPref = $ErrorActionPreference
    $ErrorActionPreference = "Continue"

    if ($Install -or -not (Test-Path "node_modules")) {
        Write-Host "  npm install..." -ForegroundColor Gray
        & npm install 2>&1 | Out-Host
        if ($LASTEXITCODE -ne 0) { $ErrorActionPreference = $prevPref; Pop-Location; Write-Host "npm install failed" -ForegroundColor Red; exit 1 }
    }

    & npm run build 2>&1 | Out-Host
    if ($LASTEXITCODE -ne 0) { $ErrorActionPreference = $prevPref; Pop-Location; Write-Host "frontend build failed" -ForegroundColor Red; exit 1 }
    $ErrorActionPreference = $prevPref
    Pop-Location

    # Sync to go:embed dir.
    $staticDir = "internal/app/static"
    if (Test-Path $staticDir) {
        Get-ChildItem -Path $staticDir -Exclude ".keep" | Remove-Item -Recurse -Force
    } else {
        New-Item -ItemType Directory -Force -Path $staticDir | Out-Null
        New-Item -ItemType File -Force -Path "$staticDir/.keep" | Out-Null
    }
    Copy-Item -Path "front/dist/*" -Destination $staticDir -Recurse -Force
    # Trim what browsers never fetch from the embed: source maps (debug
    # only) and legacy font formats (woff2 covers every modern browser).
    Get-ChildItem -Path $staticDir -Recurse -Include *.map, *.eot, *.ttf, *.woff |
        Remove-Item -Force

    # build-data.mjs (run by the vite build) writes bin/gamedata/ next to the exe.
    foreach ($f in @('bin/gamedata/mabi_tw.sqlite', 'bin/gamedata/icons.sqlite', 'bin/gamedata/manifest.json')) {
        if (-not (Test-Path $f)) { Write-Host "missing $f after the frontend build" -ForegroundColor Red; exit 1 }
    }
    Write-Host "  bin/gamedata/ ready" -ForegroundColor Green
}

# ── Tests (opt-in) ──────────────────────────────────────────────────────────
if ($Test -and -not $FrontendOnly) {
    Write-Host "`n[test] go test..." -ForegroundColor Yellow
    # Not ./... : it walks into the Go package vendored in front/node_modules.
    go test ./cmd/... ./internal/... ./lib/...
    if ($LASTEXITCODE -ne 0) { Write-Host "tests failed" -ForegroundColor Red; exit 1 }
}

# ── Backend ─────────────────────────────────────────────────────────────────
if (-not $FrontendOnly) {
    Write-Host "`n[backend] go build ./cmd/mogugi..." -ForegroundColor Yellow

    # Keep the dev build's Details tab populated too, so a binary picked out of
    # bin/ is identifiable. Version comes from run.go, same as the build does.
    . (Join-Path $PSScriptRoot 'versioninfo-lib.ps1')
    $verLine = Select-String -Path "internal/app/run.go" -Pattern '^var Version = "(.+)"' | Select-Object -First 1
    if ($verLine) {
        New-VersionResource -Version $verLine.Matches[0].Groups[1].Value
    } else {
        Write-Host "  could not read Version from run.go; building without a version resource" -ForegroundColor Yellow
    }

    # Inject the license keys when license-build.txt is present, so a binary
    # out of bin/ verifies activation like a release build. Without them the
    # license layer fails closed: Status() never passes and Activate() returns
    # "invalid" even for a good code.
    $licFlag = ""
    . (Join-Path $PSScriptRoot 'keys-lib.ps1')
    try {
        $licFlag = (Get-LicenseLDFlag).LDFlag
        Write-Host "  license keys: injected" -ForegroundColor DarkGray
    } catch {
        Write-Host "  license keys: NOT injected ($($_.Exception.Message)) - this binary cannot activate" -ForegroundColor Yellow
    }
    # Combat-hit keys: without them encrypted hit damage (client v174+) is dropped.
    try {
        $licFlag = "$licFlag $((Get-ProtocolLDFlag).LDFlag)"
        Write-Host "  combat hit keys: injected" -ForegroundColor DarkGray
    } catch {
        Write-Host "  combat hit keys: NOT injected ($($_.Exception.Message)) - encrypted damage is skipped" -ForegroundColor Yellow
    }

    if (-not (Test-Path "bin")) { New-Item -ItemType Directory -Path "bin" | Out-Null }
    $apiBin = "bin/mogugi.exe"
    go build -ldflags "$licFlag -H windowsgui" -o $apiBin ./cmd/mogugi
    if ($LASTEXITCODE -ne 0) { Write-Host "backend build failed" -ForegroundColor Red; exit 1 }
    $info = Get-Item $apiBin
    Write-Host "  $apiBin ($([math]::Round($info.Length / 1MB, 2)) MB)" -ForegroundColor Green

    if ($Replay) {
        Write-Host "`n[backend] go build ./cmd/mogugireplay..." -ForegroundColor Yellow
        go build -ldflags $licFlag -o bin/mogugireplay.exe ./cmd/mogugireplay
        if ($LASTEXITCODE -ne 0) { Write-Host "mogugireplay build failed" -ForegroundColor Red; exit 1 }
    }

    if ($Test) {
        Write-Host "`n[backend] go build ./cmd/dilmetertest..." -ForegroundColor Yellow
        go build -ldflags $licFlag -o bin/dilmetertest.exe ./cmd/dilmetertest
        if ($LASTEXITCODE -ne 0) { Write-Host "dilmetertest build failed" -ForegroundColor Red; exit 1 }
    }
}

Write-Host "`n=== OK ===" -ForegroundColor Green
