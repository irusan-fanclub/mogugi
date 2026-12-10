# Shared license build-flag processing for build.ps1, release.ps1 and dev-run.ps1.
# Dot-source via:  . (Join-Path $PSScriptRoot 'keys-lib.ps1')

function Get-LicenseLDFlag {
    param([string]$Path = "license-build.txt")

    if (-not (Test-Path $Path)) {
        throw "$Path not found (run 'go run ./cmd/keygen' and save PublicKeyHex/MacKeyHex into it)"
    }

    $vals = @{}
    foreach ($line in Get-Content $Path) {
        if ($line -match '^\s*(\w+)\s*=\s*([0-9a-fA-F]+)\s*$') { $vals[$matches[1]] = $matches[2] }
    }
    if (-not $vals.PublicKeyHex -or -not $vals.MacKeyHex) {
        throw "$Path must define PublicKeyHex=<hex> and MacKeyHex=<hex>"
    }

    $pkg = "github.com/irusan-fanclub/mogugi/lib/license"
    [pscustomobject]@{
        LDFlag = "-X $pkg.PublicKeyHex=$($vals.PublicKeyHex) -X $pkg.MacKeyHex=$($vals.MacKeyHex)"
    }
}

# Combat-hit AES key/IV (client v174+). The environment wins over the file:
#   MOGUGI_COMBAT_KEY_HEX / MOGUGI_COMBAT_IV_HEX, or protocol-keys.txt with
#   CombatHitKeyHex=<64 hex> and CombatHitIVHex=<32 hex> (never committed).
function Get-ProtocolLDFlag {
    param([string]$Path = "protocol-keys.txt")

    $vals = @{ CombatHitKeyHex = $env:MOGUGI_COMBAT_KEY_HEX; CombatHitIVHex = $env:MOGUGI_COMBAT_IV_HEX }
    if ((-not $vals.CombatHitKeyHex -or -not $vals.CombatHitIVHex) -and (Test-Path $Path)) {
        foreach ($line in Get-Content $Path) {
            if ($line -match '^\s*(\w+)\s*=\s*([0-9a-fA-F]+)\s*$' -and -not $vals[$matches[1]]) { $vals[$matches[1]] = $matches[2] }
        }
    }
    if ($vals.CombatHitKeyHex -notmatch '^[0-9a-fA-F]{64}$' -or $vals.CombatHitIVHex -notmatch '^[0-9a-fA-F]{32}$') {
        throw "combat hit keys missing: set MOGUGI_COMBAT_KEY_HEX/MOGUGI_COMBAT_IV_HEX or put CombatHitKeyHex=<64 hex> and CombatHitIVHex=<32 hex> in $Path"
    }

    $pkg = "github.com/irusan-fanclub/mogugi/lib/packet"
    [pscustomobject]@{
        LDFlag = "-X $pkg.CombatHitKeyHex=$($vals.CombatHitKeyHex) -X $pkg.CombatHitIVHex=$($vals.CombatHitIVHex)"
    }
}
