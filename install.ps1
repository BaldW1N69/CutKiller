# CutKiller - installation Windows (PowerShell)
#   powershell -ExecutionPolicy Bypass -File install.ps1
# Crée .venv, installe CutKiller (+ CUDA si une carte NVIDIA est présente), vérifie FFmpeg, lance le diagnostic.
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

function Have($cmd) { [bool](Get-Command $cmd -ErrorAction SilentlyContinue) }

# 1. Python 3.10+
$py = if (Have "py") { "py" } elseif (Have "python") { "python" } else { $null }
if (-not $py) {
    Write-Host "Python introuvable. Installe-le : winget install Python.Python.3.12 (puis rouvre le terminal)." -ForegroundColor Red
    exit 1
}
$ver = & $py -c "import sys; print('%d.%d' % sys.version_info[:2])"
if ([version]$ver -lt [version]"3.10") { Write-Host "Python $ver trop ancien (3.10+ requis)." -ForegroundColor Red; exit 1 }

# 2. FFmpeg
if (-not (Have "ffmpeg")) {
    Write-Host "FFmpeg introuvable." -ForegroundColor Yellow
    if (Have "winget") {
        $ans = Read-Host "L'installer avec winget (Gyan.FFmpeg) ? [O/n]"
        if ($ans -eq "" -or $ans -match "^[oOyY]") {
            winget install --id Gyan.FFmpeg -e --accept-source-agreements --accept-package-agreements
            Write-Host "FFmpeg installé. Rouvre le terminal puis relance install.ps1 (PATH mis à jour)." -ForegroundColor Yellow
            exit 0
        }
    }
    Write-Host "Installe FFmpeg puis relance ce script (ou définis CUTKILLER_FFMPEG_DIR)." -ForegroundColor Red
    exit 1
}

# 3. Environnement virtuel + paquet
if (-not (Test-Path ".venv")) { & $py -m venv .venv }
$vpy = ".\.venv\Scripts\python.exe"
& $vpy -m pip install --upgrade pip | Out-Null
$extras = "dev"
if (Have "nvidia-smi") { $extras = "dev,cuda"; Write-Host "Carte NVIDIA détectée : installation des DLL CUDA (cuBLAS, cuDNN)." }
& $vpy -m pip install -e ".[$extras]"

# 4. Diagnostic
& ".\.venv\Scripts\cutkiller.exe" doctor
Write-Host "`nActive l'environnement avant usage : .\.venv\Scripts\Activate.ps1" -ForegroundColor Green
