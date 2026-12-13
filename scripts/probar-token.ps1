#requires -Version 7
<#
.SYNOPSIS
  Prueba un token de Cloudflare para Curul Abierta y, si sirve, lo guarda como secreto en GitHub.

.DESCRIPTION
  1. Pide el token sin mostrarlo en pantalla.
  2. Comprueba que esté activo.
  3. Comprueba que pueda ver los proyectos de Cloudflare Pages de la cuenta.
  4. Si todo está bien, ofrece guardarlo en GitHub (secreto CLOUDFLARE_API_TOKEN).
  El token no se escribe en ningún archivo ni queda en el historial de la terminal.

.EXAMPLE
  pwsh scripts/probar-token.ps1
#>
param(
    [string]$Cuenta = 'acebaa89824af7401ab8cf03f51bd27f',
    [string]$Repo = 'FazeMike1/curul-abierta'
)

$ErrorActionPreference = 'Stop'

function Write-Ok([string]$t) { Write-Host "  ✔ $t" -ForegroundColor Green }
function Write-Mal([string]$t) { Write-Host "  ✘ $t" -ForegroundColor Red }

$seguro = Read-Host -AsSecureString 'Pega el token de Cloudflare (no se verá) y pulsa Enter'
$token = ConvertFrom-SecureString -SecureString $seguro -AsPlainText
if ([string]::IsNullOrWhiteSpace($token)) { Write-Mal 'No pegaste nada.'; exit 1 }
$token = $token.Trim()
$cabeceras = @{ Authorization = "Bearer $token" }

function Invoke-Cf([string]$url) {
    try {
        return Invoke-RestMethod -Uri $url -Headers $cabeceras -TimeoutSec 30
    } catch {
        $cuerpo = $_.ErrorDetails.Message
        if ($cuerpo) { try { return $cuerpo | ConvertFrom-Json } catch {} }
        return [pscustomobject]@{ success = $false; errors = @(@{ message = $_.Exception.Message }) }
    }
}

Write-Host ''
Write-Host 'Probando el token...' -ForegroundColor Cyan

# 1. ¿Está activo? (los tokens de usuario y los de cuenta se verifican en rutas distintas)
$v = Invoke-Cf 'https://api.cloudflare.com/client/v4/user/tokens/verify'
if (-not $v.success) { $v = Invoke-Cf "https://api.cloudflare.com/client/v4/accounts/$Cuenta/tokens/verify" }
if ($v.success -and $v.result.status -eq 'active') {
    Write-Ok 'El token es válido y está activo.'
    if ($v.result.expires_on) { Write-Host "    Vence: $($v.result.expires_on)" }
} else {
    Write-Mal 'El token no es válido, está vencido o fue revocado.'
    Write-Host "    Detalle: $(($v.errors | ForEach-Object { $_.message }) -join '; ')"
    exit 1
}

# 2. ¿Puede usar Cloudflare Pages en la cuenta correcta?
$p = Invoke-Cf "https://api.cloudflare.com/client/v4/accounts/$Cuenta/pages/projects"
if ($p.success) {
    $nombres = @($p.result | ForEach-Object { $_.name })
    Write-Ok 'Tiene permiso sobre Cloudflare Pages en tu cuenta.'
    if ($nombres.Count) { Write-Host "    Proyectos que ve: $($nombres -join ', ')" } else { Write-Host '    Aún no hay proyectos (se creará curul-abierta la primera vez).' }
} else {
    Write-Mal 'El token NO tiene permiso sobre Cloudflare Pages en esta cuenta.'
    Write-Host '    Edita el token en dash.cloudflare.com/profile/api-tokens y deja:'
    Write-Host '      Permissions:       Account → Cloudflare Pages → Edit'
    Write-Host '      Account Resources: Include → tu cuenta'
    exit 1
}
Write-Host '    Nota: Cloudflare no deja comprobar "Edit" sin publicar algo; si elegiste "Read",'
Write-Host '    la primera publicación fallará con un error de permisos y bastará con cambiarlo a "Edit".'

# 3. Guardar en GitHub
Write-Host ''
$r = Read-Host "¿Guardarlo como secreto CLOUDFLARE_API_TOKEN en $Repo? (s/n)"
if ($r -match '^[sS]') {
    $token | gh secret set CLOUDFLARE_API_TOKEN --repo $Repo
    if ($LASTEXITCODE -eq 0) { Write-Ok 'Guardado en GitHub. Ya puede publicar cuando la verificación pase.' }
    else { Write-Mal 'No se pudo guardar en GitHub (¿gh auth login?).'; exit 1 }
} else {
    Write-Host 'No se guardó en GitHub.'
}
Remove-Variable token, seguro, cabeceras -ErrorAction SilentlyContinue
