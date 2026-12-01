#!/usr/bin/env bash
# Manual alternative to `npm run db:setup` using sqlcmd (users are still created by the Node script).
#   ./run_all.sh -S localhost -U sa -P 'YourStrong!Passw0rd'
set -euo pipefail
ARGS="$*"; PLATFORM_DB=${PLATFORM_DB:-RCQ_Platform}; TENANT_DB=${TENANT_DB:-RCQ_T_MSD}
sqlcmd $ARGS -Q "IF DB_ID('$PLATFORM_DB') IS NULL CREATE DATABASE [$PLATFORM_DB]; IF DB_ID('$TENANT_DB') IS NULL CREATE DATABASE [$TENANT_DB];"
for f in platform/01_platform_schema.sql platform/02_platform_seed.sql; do echo "• $f"; sqlcmd $ARGS -d "$PLATFORM_DB" -b -i "$f"; done
for f in tenant/10_tenant_core_schema.sql tenant/11_tenant_dash_schema.sql tenant/12_tenant_views_procs.sql tenant/13_tenant_config_seed.sql tenant/14_tenant_demo_seed.sql; do
  echo "• $f"; sqlcmd $ARGS -d "$TENANT_DB" -b -i "$f"; done
echo "• generating demo data"; sqlcmd $ARGS -d "$TENANT_DB" -b -t 600 -Q "EXEC dash.usp_SeedDemoData"
echo "Done. Now run: cd ../server && npm run db:setup -- --no-demo-data   (creates users, KPI registry, portfolio)"
