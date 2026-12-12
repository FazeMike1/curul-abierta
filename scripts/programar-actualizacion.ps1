#requires -Version 7
<#
.SYNOPSIS
  Registra (o actualiza) la tarea programada de Windows que ejecuta scripts/actualizar.ps1 cada semana.

.DESCRIPTION
  - Corre cada semana el día y la hora indicados (por defecto domingo 03:00, después de la
    actualización nocturna de GitHub Actions) con tu usuario.
  - Renueva la financiación de campañas y la sube a GitHub; GitHub Actions publica.
  - Si el PC estaba apagado o suspendido a esa hora, corre en cuanto vuelva a estar disponible.
  - Solo corre con la sesión iniciada: así usa tus credenciales de git ya guardadas,
    sin guardar contraseñas ni tokens en la tarea.
  - No se lanzan dos corridas a la vez y cada una tiene un límite de 3 horas.

.EXAMPLE
  pwsh scripts/programar-actualizacion.ps1                       # domingos 03:00
  pwsh scripts/programar-actualizacion.ps1 -Dia Wednesday -Hora 23:30
  pwsh scripts/programar-actualizacion.ps1 -Quitar    # elimina la tarea
#>
param(
    [string]$Hora = '03:00',
    [System.DayOfWeek]$Dia = 'Sunday',
    [string]$Nombre = 'Curul Abierta - actualizacion semanal',
    [string]$NombreAnterior = 'Curul Abierta - actualizacion nocturna',
    [switch]$Quitar
)

$ErrorActionPreference = 'Stop'

if ($Quitar) {
    foreach ($n in $Nombre, $NombreAnterior) { Unregister-ScheduledTask -TaskName $n -Confirm:$false -ErrorAction SilentlyContinue }
    Write-Host "Tarea '$Nombre' eliminada." -ForegroundColor Green
    return
}

$script = Join-Path $PSScriptRoot 'actualizar.ps1'
$raiz = Split-Path -Parent $PSScriptRoot
$pwsh = (Get-Command pwsh -ErrorAction Stop).Source

$accion = New-ScheduledTaskAction -Execute $pwsh `
    -Argument "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$script`"" `
    -WorkingDirectory $raiz
# Quita la tarea nocturna anterior: ahora la actualización diaria la hace GitHub Actions.
Unregister-ScheduledTask -TaskName $NombreAnterior -Confirm:$false -ErrorAction SilentlyContinue
$disparador = New-ScheduledTaskTrigger -Weekly -DaysOfWeek $Dia -At ([datetime]::ParseExact($Hora, 'HH:mm', $null))
$ajustes = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit (New-TimeSpan -Hours 3) -MultipleInstances IgnoreNew -RunOnlyIfNetworkAvailable
$principal = New-ScheduledTaskPrincipal -UserId ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $Nombre -Action $accion -Trigger $disparador -Settings $ajustes -Principal $principal `
    -Description 'Renueva la financiación de campañas de Curul Abierta y la sube a GitHub (GitHub Actions publica). Registros en data/logs.' -Force | Out-Null

$tarea = Get-ScheduledTask -TaskName $Nombre
$info = $tarea | Get-ScheduledTaskInfo
Write-Host "Tarea registrada: '$Nombre'" -ForegroundColor Green
Write-Host "  Ejecuta:        $pwsh -File $script"
Write-Host "  Próxima corrida: $($info.NextRunTime)"
Write-Host "  Registros:      $(Join-Path $raiz 'data/logs')"
Write-Host "Para correrla ahora: Start-ScheduledTask -TaskName '$Nombre'"
