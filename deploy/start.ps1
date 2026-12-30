$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
if (-not (Test-Path -LiteralPath '.env')) {Copy-Item -LiteralPath '.env.example' -Destination '.env'}
$lines = [System.Collections.Generic.List[string]]::new()
$lines.AddRange([string[]](Get-Content -LiteralPath '.env' -Encoding UTF8))
function Set-HkMissingSetting([string]$Name, [bool]$Random = $false, [bool]$Private = $false) {
    $index = -1
    for ($j=0; $j -lt $lines.Count; $j++) {
        if ($lines[$j].StartsWith("$Name=")) {
            if ($lines[$j].Length -gt $Name.Length + 1) {return}
            $index=$j
            break
        }
    }
    if ($Random) {
        $bytes = New-Object byte[] 48
        $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
        try {$rng.GetBytes($bytes)} finally {$rng.Dispose()}
        $value=[Convert]::ToBase64String($bytes)
    } elseif ($Private) {
        $value = [System.Net.NetworkCredential]::new('',(Read-Host $Name -AsSecureString)).Password
    } else {$value=(Read-Host $Name).Trim()}
    if (!$value -or $value.Contains("'")) {throw "Set $Name manually in .env."}
    $entry="$Name='$value'"
    if ($index -ge 0) {$lines[$index]=$entry} else {$lines.Add($entry)}
}
Set-HkMissingSetting 'MONGODB_URI' $false $true
if (-not ($lines -match '^ADMIN_EMAIL=.+')) {
    Set-HkMissingSetting 'ADMIN_EMAIL'
    Write-Host 'Use 12 to 72 characters including uppercase, lowercase, a number and a symbol.'
    Set-HkMissingSetting 'ADMIN_PASSWORD' $false $true
}
Set-HkMissingSetting 'SMTP_HOST'
Set-HkMissingSetting 'SMTP_USERNAME'
Set-HkMissingSetting 'SMTP_PASSWORD' $false $true
Set-HkMissingSetting 'SMTP_FROM'
Set-HkMissingSetting 'OTP_SECRET' $true
Set-HkMissingSetting 'BRIDGE_SECRET' $true
[System.IO.File]::WriteAllLines((Join-Path $PWD '.env'),$lines,[System.Text.UTF8Encoding]::new($false))
docker compose up --build --detach --wait
if ($LASTEXITCODE -ne 0) {throw 'Startup failed. Check Docker Desktop and docker compose logs.'}
$port = (Get-Content -LiteralPath '.env' | Where-Object { $_ -match '^APP_PORT=' }) -replace '^APP_PORT=',''
if (-not $port) { $port = '8000' }
if ($port -match '^\d+$') {Start-Process "http://127.0.0.1:$port"}
