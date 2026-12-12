#requires -Version 7
<#
.SYNOPSIS
  Verifica y publica dist/ en Cloudflare Pages (subida directa con wrangler, sin git).
.PARAMETER ProjectName
  Nombre del proyecto en Cloudflare Pages (por defecto: curul-abierta).
#>
param(
    [string]$ProjectName = 'curul-abierta'
)

$ErrorActionPreference = 'Stop'
$env:PYTHONIOENCODING = 'utf-8'
$raiz = Split-Path -Parent $PSScriptRoot
Set-Location $raiz

Write-Host '1/3 Verificando dist/ antes de publicar...' -ForegroundColor Cyan
python scripts/verificar_publicacion.py
if ($LASTEXITCODE -ne 0) {
    Write-Host 'La verificación falló: no se publica nada. Corrige lo indicado arriba.' -ForegroundColor Red
    exit 1
}

Write-Host '2/3 Comprobando sesión de Cloudflare...' -ForegroundColor Cyan
$quien = (npx wrangler whoami 2>&1 | Out-String)
if ($LASTEXITCODE -ne 0 -or $quien -match 'not authenticated|You are not logged in') {
    Write-Host 'Wrangler no ha iniciado sesión. Ejecuta: npx wrangler login' -ForegroundColor Yellow
    exit 1
}

$proyectos = (npx wrangler pages project list 2>&1 | Out-String)
if ($proyectos -notmatch [regex]::Escape($ProjectName)) {
    Write-Host "Creando el proyecto '$ProjectName' en Cloudflare Pages (solo la primera vez)..." -ForegroundColor Cyan
    npx wrangler pages project create $ProjectName --production-branch main
    if ($LASTEXITCODE -ne 0) {
        Write-Host 'No se pudo crear el proyecto. Revisa el nombre (debe ser único en pages.dev) o créalo desde el panel de Cloudflare.' -ForegroundColor Red
        exit 1
    }
}

Write-Host "3/3 Publicando dist/ en el proyecto '$ProjectName'..." -ForegroundColor Cyan
npx wrangler pages deploy dist --project-name $ProjectName --branch main --commit-dirty=true
if ($LASTEXITCODE -ne 0) {
    Write-Host 'La publicación falló. Si el error es de autenticación, ejecuta: npx wrangler login' -ForegroundColor Red
    exit 1
}
Write-Host 'Publicación completada.' -ForegroundColor Green
