# Registers a Task Scheduler task that starts the collector at boot (no login
# needed) and at logon, and keeps it running on battery.
# Run in PowerShell "as Administrator":
#   powershell -ExecutionPolicy Bypass -File .\install-task.ps1
# Remove:   Unregister-ScheduledTask -TaskName CarsFinderCollector -Confirm:$false
param(
  [string]$TaskName = 'CarsFinderCollector',
  # S4U = runs whether the user is logged on or not, without storing a password.
  # Use 'Interactive' if S4U is not allowed on this PC (then it only runs after logon).
  [ValidateSet('S4U', 'Interactive')]
  [string]$LogonType = 'S4U'
)
$ErrorActionPreference = 'Stop'

$cmd = Join-Path $PSScriptRoot 'run-collector.cmd'
if (-not (Test-Path $cmd)) { throw "Not found: $cmd" }
$user = "$env:USERDOMAIN\$env:USERNAME"

$action = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument "/c `"$cmd`""
$triggers = @(
  (New-ScheduledTaskTrigger -AtStartup),
  (New-ScheduledTaskTrigger -AtLogOn -User $user)
)
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType $LogonType -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -StartWhenAvailable `
  -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -RestartCount 999 `
  -RestartInterval (New-TimeSpan -Minutes 1) `
  -MultipleInstances IgnoreNew

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $triggers `
  -Principal $principal -Settings $settings -Force `
  -Description 'Cars Finder: AUTO.RIA collector -> Cloudflare Worker' | Out-Null
Start-ScheduledTask -TaskName $TaskName
Write-Host "Task '$TaskName' registered and started. Logs: $(Resolve-Path (Join-Path $PSScriptRoot '..\..'))\logs\collector.log"
