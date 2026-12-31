param(
  [Parameter(Mandatory=$true)][string]$CliPath,
  [Parameter(Mandatory=$true)][string]$ProjectPath,
  [int]$IdePort = 0
)
$ErrorActionPreference = 'SilentlyContinue'
if ($IdePort -gt 0) {
  & $CliPath quit --port $IdePort | Out-Null
} else {
  & $CliPath close --project $ProjectPath | Out-Null
}
exit 0
