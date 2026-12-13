#requires -Version 7
<#
.SYNOPSIS
  Actualización de Curul Abierta desde este PC.

.DESCRIPTION
  Modo normal (tarea semanal, scripts/programar-actualizacion.ps1):
  - Trae de GitHub lo que guardó la actualización nocturna de GitHub Actions.
  - Renueva la financiación de campañas (CNE × SECOP II). Esto solo puede hacerse aquí:
    los PDF del CNE traen cédulas completas y nunca se suben.
  - Verifica privacidad y archivos, y sube a GitHub solo dist/campanas-data.json.
    Ese push hace que GitHub Actions publique el sitio.
  - La primera semana de cada mes renueva por completo la enumeración del CNE y SECOP.
  Modo -Local: además actualiza contratos y títulos y publica desde este PC, sin GitHub.
  Cada paso es independiente: si uno falla, se restaura el archivo anterior.
  Registros en data/logs/ (los 60 más recientes) y resumen en data/logs/ultimo.json.

.PARAMETER SinPublicar
  Actualiza y verifica, pero no sube a GitHub ni publica.

.PARAMETER Completa
  Fuerza la renovación completa del CNE y de SECOP.

.PARAMETER ForzarContratos
  Con -Local, pasa --forzar a build-contracts.py para ignorar el control de sanidad (caída >20 %
  frente al archivo anterior). Úsalo solo tras comprobar que la caída es real.

.PARAMETER Local
  Hace todo desde este PC y publica con publicar.ps1 (respaldo si GitHub Actions no está disponible).

.EXAMPLE
  pwsh scripts/actualizar.ps1 -SinPublicar
#>
param(
    [switch]$SinPublicar,
    [switch]$Completa,
    [switch]$Local,
    [switch]$ForzarContratos,
    [string]$ProjectName = 'curul-abierta'
)

$ErrorActionPreference = 'Continue'
$env:PYTHONIOENCODING = 'utf-8'
$raiz = Split-Path -Parent $PSScriptRoot
Set-Location $raiz

$logs = Join-Path $raiz 'data/logs'
New-Item -ItemType Directory -Force -Path $logs | Out-Null
$inicio = Get-Date
$sello = $inicio.ToString('yyyyMMdd-HHmm')
$log = Join-Path $logs "actualizar-$sello.log"
Start-Transcript -Path $log -Append | Out-Null

# Evita dos corridas a la vez (por ejemplo, la nocturna y una manual).
$candado = Join-Path $logs 'actualizar.lock'
if (Test-Path $candado) {
    $edad = (Get-Date) - (Get-Item $candado).LastWriteTime
    if ($edad.TotalHours -lt 3) {
        Write-Host "Ya hay una actualización en curso (candado de hace $([int]$edad.TotalMinutes) min). Se cancela." -ForegroundColor Yellow
        Stop-Transcript | Out-Null
        exit 2
    }
    Remove-Item $candado -Force
}
Set-Content -Path $candado -Value $PID

$resultados = [System.Collections.Generic.List[object]]::new()

function Test-Json([string]$ruta) {
    if (-not (Test-Path $ruta)) { return $false }
    try { Get-Content -Raw -Path $ruta | ConvertFrom-Json -Depth 100 | Out-Null; return $true } catch { return $false }
}

function Invoke-Paso {
    param(
        [string]$Nombre,
        [string]$Comando,
        [string[]]$Argumentos,
        [string[]]$Salidas = @(),
        [int]$MinutosMax = 40
    )
    Write-Host ""
    Write-Host "== $Nombre" -ForegroundColor Cyan
    $t0 = Get-Date
    # Copia de seguridad de las salidas para restaurarlas si el paso falla.
    $respaldos = @{}
    foreach ($s in $Salidas) {
        if (Test-Path $s) {
            $copia = "$s.respaldo"
            Copy-Item -Path $s -Destination $copia -Force
            $respaldos[$s] = $copia
        }
    }
    $proc = Start-Process -FilePath $Comando -ArgumentList $Argumentos -NoNewWindow -PassThru `
        -RedirectStandardOutput "$log.tmp.out" -RedirectStandardError "$log.tmp.err"
    $terminado = $proc.WaitForExit($MinutosMax * 60 * 1000)
    if (-not $terminado) { try { $proc.Kill($true) } catch {} }
    foreach ($f in "$log.tmp.out", "$log.tmp.err") {
        if (Test-Path $f) { Get-Content $f | Select-Object -Last 40 | ForEach-Object { Write-Host "   $_" }; Remove-Item $f -Force }
    }
    $ok = $terminado -and $proc.ExitCode -eq 0
    $motivo = if (-not $terminado) { "superó $MinutosMax min" } elseif ($proc.ExitCode -ne 0) { "código $($proc.ExitCode)" } else { '' }
    if ($ok) {
        foreach ($s in $Salidas) {
            if ($s -like '*.json' -and -not (Test-Json $s)) { $ok = $false; $motivo = "JSON inválido: $s"; break }
        }
    }
    if (-not $ok) {
        foreach ($s in $respaldos.Keys) { Copy-Item -Path $respaldos[$s] -Destination $s -Force }
        Write-Host "   FALLÓ ($motivo). Se conserva el dato anterior." -ForegroundColor Red
    } else {
        Write-Host "   OK" -ForegroundColor Green
    }
    foreach ($c in $respaldos.Values) { Remove-Item $c -Force -ErrorAction SilentlyContinue }
    $resultados.Add([pscustomobject]@{ paso = $Nombre; ok = $ok; motivo = $motivo; segundos = [int]((Get-Date) - $t0).TotalSeconds })
}

try {
    $mensual = $Completa -or $inicio.Day -le 7
    $modo = if ($Local) { 'local (publica desde este PC)' } else { 'PC + GitHub (campañas; GitHub Actions publica)' }
    Write-Host "Actualización de Curul Abierta · $($inicio.ToString('yyyy-MM-dd HH:mm')) · $modo · $(if ($mensual) {'renovación completa'} else {'incremental'})"

    if (-not $Local) {
        # Trae lo que GitHub Actions guardó cada noche, para no pisarlo.
        # dist/actualizacion.json también lo escribe Actions: una copia local modificada (p. ej. de una
        # corrida con -SinPublicar) bloquearía el pull, así que se descarta; esta corrida la vuelve a escribir.
        git checkout --quiet -- dist/actualizacion.json 2>$null
        Invoke-Paso -Nombre 'Traer cambios de GitHub' -Comando 'git' -Argumentos @('pull', '--ff-only', '--quiet') -MinutosMax 5
        if (-not $resultados[-1].ok) { throw 'No se pudo actualizar desde GitHub (¿hay cambios locales sin guardar?). Se cancela para no crear conflictos.' }
    } else {
        # Código de salida ≠ 0 (descarga fallida o control de sanidad contra datos truncados): no se escribe
        # nada y Invoke-Paso restaura el archivo anterior de todos modos.
        $argsContratos = if ($ForzarContratos) { @('scripts/build-contracts.py', '--forzar') } else { @('scripts/build-contracts.py') }
        Invoke-Paso -Nombre 'Contratos del Congreso (SECOP II)' -Comando 'python' `
            -Argumentos $argsContratos -Salidas @('dist/contracts-data.json')
        Invoke-Paso -Nombre 'Títulos de proyectos' -Comando 'python' `
            -Argumentos @('scripts/proyectos_titulos.py') -Salidas @('dist/proyectos-titulos.json') -MinutosMax 20
    }

    # Directorio interno que usa el cruce de campañas.
    Invoke-Paso -Nombre 'Directorio de congresistas' -Comando 'node' `
        -Argumentos @('scripts/roster.js') -Salidas @('data/roster.json') -MinutosMax 5

    # Financiación de campañas × SECOP II. Solo aquí: necesita los PDF del CNE (con cédulas
    # completas), que nunca salen de este PC. Semanal: consulta solo documentos nuevos;
    # la primera semana de cada mes renueva la enumeración del CNE y todo SECOP.
    $argsCampanas = if ($mensual) { @('scripts/campanas.py', '--refresh-enum') } else { @('scripts/campanas.py', '--reuse-secop') }
    Invoke-Paso -Nombre 'Financiación de campañas' -Comando 'python' `
        -Argumentos $argsCampanas -Salidas @('dist/campanas-data.json') -MinutosMax 60

    Invoke-Paso -Nombre 'Registro de intereses (validación)' -Comando 'python' `
        -Argumentos @('scripts/intereses.py') -MinutosMax 5
    $interesesOk = $resultados[-1].ok

    # Los votos por municipio no se regeneran: el escrutinio de 2026 está cerrado.

    # Fuera de -Local los contratos los genera GitHub Actions: su antigüedad no debe impedir subir campañas.
    $argsVerif = if ($Local) { @('scripts/verificar_publicacion.py') } else { @('scripts/verificar_publicacion.py', '--solo-datos', '--sin-frescura') }
    Invoke-Paso -Nombre 'Verificación' -Comando 'python' -Argumentos $argsVerif -MinutosMax 5
    $verificado = $resultados[-1].ok -and $interesesOk

    if ($SinPublicar) {
        Write-Host "`n== Sin subir ni publicar (-SinPublicar)." -ForegroundColor Yellow
        $resultados.Add([pscustomobject]@{ paso = 'Subir / publicar'; ok = $true; motivo = 'omitido'; segundos = 0 })
    } elseif (-not $verificado) {
        Write-Host "`n== No se sube ni se publica: la verificación falló." -ForegroundColor Red
        $resultados.Add([pscustomobject]@{ paso = 'Subir / publicar'; ok = $false; motivo = 'verificación fallida'; segundos = 0 })
    } elseif ($Local) {
        Write-Host "`n== Publicando en Cloudflare Pages ($ProjectName)" -ForegroundColor Cyan
        $t0 = Get-Date
        & pwsh -NoProfile -File (Join-Path $PSScriptRoot 'publicar.ps1') -ProjectName $ProjectName
        $ok = $LASTEXITCODE -eq 0
        $resultados.Add([pscustomobject]@{ paso = 'Publicación'; ok = $ok; motivo = $(if ($ok) { '' } else { "código $LASTEXITCODE" }); segundos = [int]((Get-Date) - $t0).TotalSeconds })
    } else {
        # Solo se sube el resultado ya anonimizado; el push activa la publicación en GitHub Actions.
        $t0 = Get-Date
        git add -- dist/campanas-data.json dist/actualizacion.json
        git diff --cached --quiet -- dist/campanas-data.json dist/actualizacion.json
        if ($LASTEXITCODE -eq 0) {
            Write-Host "`n== Campañas sin cambios: nada que subir." -ForegroundColor Green
            $resultados.Add([pscustomobject]@{ paso = 'Subir a GitHub'; ok = $true; motivo = 'sin cambios'; segundos = 0 })
        } else {
            Write-Host "`n== Subiendo campañas a GitHub (Actions publicará)" -ForegroundColor Cyan
            git commit --quiet -m "Datos: financiación de campañas $($inicio.ToString('yyyy-MM-dd'))" -- dist/campanas-data.json dist/actualizacion.json
            $ok = $LASTEXITCODE -eq 0
            if ($ok) { git push --quiet origin main; $ok = $LASTEXITCODE -eq 0 }
            $resultados.Add([pscustomobject]@{ paso = 'Subir a GitHub'; ok = $ok; motivo = $(if ($ok) { '' } else { 'commit o push falló' }); segundos = [int]((Get-Date) - $t0).TotalSeconds })
        }
    }
}
catch {
    Write-Host "ERROR: $_" -ForegroundColor Red
    $resultados.Add([pscustomobject]@{ paso = 'Corrida'; ok = $false; motivo = "$_"; segundos = 0 })
}
finally {
    $fallidos = @($resultados | Where-Object { -not $_.ok })
    Write-Host ""
    Write-Host "Resumen:" -ForegroundColor Cyan
    $resultados | Format-Table -AutoSize | Out-String | Write-Host
    [pscustomobject]@{
        inicio    = $inicio.ToString('o')
        fin       = (Get-Date).ToString('o')
        registro  = (Split-Path $log -Leaf)
        fallidos  = $fallidos.Count
        pasos     = $resultados
    } | ConvertTo-Json -Depth 5 | Set-Content -Path (Join-Path $logs 'ultimo.json') -Encoding utf8
    Get-ChildItem $logs -Filter 'actualizar-*.log' | Sort-Object LastWriteTime -Descending | Select-Object -Skip 60 | Remove-Item -Force -ErrorAction SilentlyContinue
    Remove-Item $candado -Force -ErrorAction SilentlyContinue
    Stop-Transcript | Out-Null
}
exit $(if ($fallidos.Count) { 1 } else { 0 })
