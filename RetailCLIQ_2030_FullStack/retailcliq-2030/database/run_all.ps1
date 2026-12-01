# Manual alternative to `npm run db:setup` using sqlcmd (Windows PowerShell).
#   .\run_all.ps1 -Server localhost -User sa -Password 'YourStrong!Passw0rd'
param([string]$Server = "localhost", [string]$User = "sa", [string]$Password, [string]$PlatformDb = "RCQ_Platform", [string]$TenantDb = "RCQ_T_MSD")
$ErrorActionPreference = "Stop"
$auth = if ($Password) { @("-U", $User, "-P", $Password) } else { @("-E") }
sqlcmd -S $Server @auth -Q "IF DB_ID('$PlatformDb') IS NULL CREATE DATABASE [$PlatformDb]; IF DB_ID('$TenantDb') IS NULL CREATE DATABASE [$TenantDb];"
foreach ($f in "platform\01_platform_schema.sql", "platform\02_platform_seed.sql") { Write-Host "• $f"; sqlcmd -S $Server @auth -d $PlatformDb -b -i $f }
foreach ($f in "tenant\10_tenant_core_schema.sql", "tenant\11_tenant_dash_schema.sql", "tenant\12_tenant_views_procs.sql", "tenant\13_tenant_config_seed.sql", "tenant\14_tenant_demo_seed.sql") {
  Write-Host "• $f"; sqlcmd -S $Server @auth -d $TenantDb -b -i $f }
Write-Host "• generating demo data"; sqlcmd -S $Server @auth -d $TenantDb -b -t 600 -Q "EXEC dash.usp_SeedDemoData"
Write-Host "Done. Now run: cd ..\server; npm run db:setup -- --no-demo-data"
