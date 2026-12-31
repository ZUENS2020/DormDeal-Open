param(
  [Parameter(Mandatory=$true)][string]$CliPath,
  [Parameter(Mandatory=$true)][string]$ProjectPath,
  [int]$AutomationPort = 9420
)
$ErrorActionPreference = 'Stop'
& $CliPath auto --project $ProjectPath --auto-port $AutomationPort --trust-project --lang en
exit $LASTEXITCODE
