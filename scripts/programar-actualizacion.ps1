#requires -Version 7
<#
.SYNOPSIS
  Registra (o actualiza) la tarea programada de Windows que ejecuta scripts/actualizar.ps1 cada noche.

.DESCRIPTION
  - Corre todos los días a la hora indicada (por defecto 02:00) con tu usuario.
  - Si el PC estaba apagado o suspendido a esa hora, corre en cuanto vuelva a estar disponible.
  - Solo corre con la sesión iniciada: así usa tu inicio de sesión de Cloudflare (npx wrangler login)
    sin guardar contraseñas ni tokens en la tarea.
  - No se lanzan dos corridas a la vez y cada una tiene un límite de 3 horas.

.EXAMPLE
  pwsh scripts/programar-actualizacion.ps1            # 02:00 cada noche
  pwsh scripts/programar-actualizacion.ps1 -Hora 23:30
  pwsh scripts/programar-actualizacion.ps1 -Quitar    # elimina la tarea
#>
param(
    [string]$Hora = '02:00',
    [string]$Nombre = 'Curul Abierta - actualizacion nocturna',
    [switch]$Quitar
)

$ErrorActionPreference = 'Stop'

if ($Quitar) {
    Unregister-ScheduledTask -TaskName $Nombre -Confirm:$false -ErrorAction SilentlyContinue
    Write-Host "Tarea '$Nombre' eliminada." -ForegroundColor Green
    return
}

$script = Join-Path $PSScriptRoot 'actualizar.ps1'
$raiz = Split-Path -Parent $PSScriptRoot
$pwsh = (Get-Command pwsh -ErrorAction Stop).Source

$accion = New-ScheduledTaskAction -Execute $pwsh `
    -Argument "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$script`"" `
    -WorkingDirectory $raiz
$disparador = New-ScheduledTaskTrigger -Daily -At ([datetime]::ParseExact($Hora, 'HH:mm', $null))
$ajustes = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit (New-TimeSpan -Hours 3) -MultipleInstances IgnoreNew -RunOnlyIfNetworkAvailable
$principal = New-ScheduledTaskPrincipal -UserId ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $Nombre -Action $accion -Trigger $disparador -Settings $ajustes -Principal $principal `
    -Description 'Actualiza los datos de Curul Abierta y publica dist/ en Cloudflare Pages si pasa la verificación. Registros en data/logs.' -Force | Out-Null

$tarea = Get-ScheduledTask -TaskName $Nombre
$info = $tarea | Get-ScheduledTaskInfo
Write-Host "Tarea registrada: '$Nombre'" -ForegroundColor Green
Write-Host "  Ejecuta:        $pwsh -File $script"
Write-Host "  Próxima corrida: $($info.NextRunTime)"
Write-Host "  Registros:      $(Join-Path $raiz 'data/logs')"
Write-Host "Para correrla ahora: Start-ScheduledTask -TaskName '$Nombre'"
