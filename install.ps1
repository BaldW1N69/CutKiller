# CutKiller - installation Windows (PowerShell), depuis le dossier du dépôt :
#   powershell -ExecutionPolicy Bypass -File install.ps1
# Vérifie Node 22+, FFmpeg et uv (propose winget pour ce qui manque), installe les
# dépendances JS et les workers Python, crée le fichier des clés d'API, lance le diagnostic.
# Mêmes étapes que la CI Windows (.github/workflows/platforms.yml).
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

function Have($cmd) { [bool](Get-Command $cmd -ErrorAction SilentlyContinue) }

function Need($cmd, $wingetId, $label) {
    if (Have $cmd) { return }
    Write-Host "$label introuvable." -ForegroundColor Yellow
    if (Have "winget") {
        $ans = Read-Host "L'installer avec winget ($wingetId) ? [O/n]"
        if ($ans -eq "" -or $ans -match "^[oOyY]") {
            winget install --id $wingetId -e --accept-source-agreements --accept-package-agreements
            Write-Host "$label installé. Rouvre le terminal (PATH mis à jour) puis relance install.ps1." -ForegroundColor Yellow
            exit 0
        }
    }
    Write-Host "Installe $label puis relance ce script." -ForegroundColor Red
    exit 1
}

# 1. Prérequis
Need "node" "OpenJS.NodeJS.LTS" "Node.js 22+"
$nodeMajor = [int]((node --version).TrimStart("v").Split(".")[0])
if ($nodeMajor -lt 22) { Write-Host "Node $(node --version) trop ancien (22+ requis) : winget upgrade OpenJS.NodeJS.LTS" -ForegroundColor Red; exit 1 }
Need "ffmpeg" "Gyan.FFmpeg" "FFmpeg"
Need "uv" "astral-sh.uv" "uv (workers Python)"

# 2. Dépendances
if (-not (Have "pnpm")) { corepack enable }
pnpm install --frozen-lockfile
Push-Location workers
uv sync --locked
Pop-Location

# 3. Clés d'API : un seul fichier, lu à chaque lancement, jamais commité
$cfg = Join-Path $env:APPDATA "cutkiller"
$envFile = Join-Path $cfg ".env"
if (-not (Test-Path $envFile)) {
    New-Item -ItemType Directory -Force -Path $cfg | Out-Null
    @"
# Clés d'API de CutKiller (gratuites). Colle chaque clé après le signe =.
FREESOUND_API_KEY=
JAMENDO_CLIENT_ID=
PEXELS_API_KEY=
PIXABAY_API_KEY=
"@ | Set-Content -Encoding UTF8 $envFile
    Write-Host "Fichier des clés créé : $envFile (remplis-le une fois, il sert à chaque lancement)." -ForegroundColor Green
}

# 4. Diagnostic
pnpm cutkiller doctor
Write-Host "`nPrêt. Exemple : pnpm cutkiller auto rush.mp4 -p short -o out --draft" -ForegroundColor Green
