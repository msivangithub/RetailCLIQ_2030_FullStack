'use strict';
/* Platform-DB datasets — licensee portfolio (m00) and tenant access review (m17). */
const { D } = require('./index');
const { buildPlatformSnapshot } = require('../../services/snapshot');

D('plat.tenants', { title: 'Tenants', mod: 'm00', db: 'platform', snapshot: false,
  cols: 'TenantCode:Code:code|Name:Company|Industry:Industry|City:City|PlanCode:Plan|used:Seats used:num|lic:Seats:num|AnnualFee:ARR:cur0|mtd:GMV (last month):cur|g:GMV growth:pct|health:Health:num|RenewalDate:Renewal:date|renewDays:Days to renew:num|AmcStatus:AMC:st|Modules:Modules:num|Logins30:Logins 30d:num',
  compute: async () => (await buildPlatformSnapshot()).tenants });
D('plat.gmv', { title: 'Tenant GMV — 12 months', mod: 'm00', db: 'platform', snapshot: false,
  compute: async () => { const T = (await buildPlatformSnapshot()).tenants; const months = [...new Set(T.flatMap(t => t.months.map(m => new Date(m).toISOString().slice(0, 7))))].sort();
    return { cols: ['m:Month', ...T.map(t => `t${t.TenantId}:${t.Name}:cur`)].join('|'),
      rows: months.map(m => { const r = { m }; T.forEach(t => { const i = t.months.findIndex(x => new Date(x).toISOString().slice(0, 7) === m); r['t' + t.TenantId] = i >= 0 ? t.trend[i] : null; }); return r; }) }; } });
D('plat.renewals', { title: 'Renewals & subscriptions', mod: 'm00', db: 'platform',
  cols: 'TenantCode:Code:code|Name:Company|PlanCode:Plan|AnnualFee:ARR:cur0|RenewalDate:Renewal:date|DaysLeft:Days left:num|AmcStatus:AMC:st|Bucket:Window:st|NextAction:Next action',
  sql: `SELECT TenantCode, Name, PlanCode, AnnualFee, RenewalDate, DATEDIFF(DAY,CAST(SYSUTCDATETIME() AS DATE),RenewalDate) DaysLeft, AmcStatus,
          CASE WHEN DATEDIFF(DAY,CAST(SYSUTCDATETIME() AS DATE),RenewalDate) < 0 THEN 'Lapsed' WHEN DATEDIFF(DAY,CAST(SYSUTCDATETIME() AS DATE),RenewalDate) <= 30 THEN '≤ 30 d'
               WHEN DATEDIFF(DAY,CAST(SYSUTCDATETIME() AS DATE),RenewalDate) <= 60 THEN '31–60 d' WHEN DATEDIFF(DAY,CAST(SYSUTCDATETIME() AS DATE),RenewalDate) <= 90 THEN '61–90 d' ELSE '> 90 d' END Bucket,
          CASE WHEN AmcStatus='Overdue' THEN 'Collect AMC before renewal call' WHEN DATEDIFF(DAY,CAST(SYSUTCDATETIME() AS DATE),RenewalDate) <= 30 THEN 'Send renewal quote' ELSE 'Quarterly business review' END NextAction
        FROM plat.Tenant WHERE IsActive=1 ORDER BY RenewalDate` });
D('plat.support', { title: 'Support SLA', mod: 'm00', db: 'platform',
  cols: 'Tenant:Tenant|Open:Open:num|Breached:Breached:num|FrtMin:First response (min):num|ResHours:Avg resolution (h):dec|P1:P1 open:num',
  sql: `SELECT t.Name Tenant, SUM(CASE WHEN s.Status<>'Resolved' THEN 1 ELSE 0 END) [Open], SUM(CASE WHEN s.Status<>'Resolved' AND DATEDIFF(HOUR,s.OpenedAt,SYSUTCDATETIME())>s.SlaHours THEN 1 ELSE 0 END) Breached,
          AVG(DATEDIFF(MINUTE,s.OpenedAt,ISNULL(s.FirstResponseAt,SYSUTCDATETIME()))*1.0) FrtMin, AVG(CASE WHEN s.ResolvedAt IS NOT NULL THEN DATEDIFF(MINUTE,s.OpenedAt,s.ResolvedAt)/60.0 END) ResHours,
          SUM(CASE WHEN s.Priority='P1' AND s.Status<>'Resolved' THEN 1 ELSE 0 END) P1
        FROM plat.SupportTicket s JOIN plat.Tenant t ON t.TenantId=s.TenantId GROUP BY t.Name ORDER BY Breached DESC` });
D('plat.tickets', { title: 'Open tickets', mod: 'm00', db: 'platform', cols: 'Tenant:Tenant|Title:Ticket|Priority:Priority:st|Status:Status:st|OpenedAt:Opened:dt|SlaHours:SLA (h):num|Breached:Breached:bool',
  sql: `SELECT t.Name Tenant, s.Title, s.Priority, s.Status, s.OpenedAt, s.SlaHours, CAST(CASE WHEN DATEDIFF(HOUR,s.OpenedAt,SYSUTCDATETIME())>s.SlaHours THEN 1 ELSE 0 END AS BIT) Breached
        FROM plat.SupportTicket s JOIN plat.Tenant t ON t.TenantId=s.TenantId WHERE s.Status<>'Resolved' ORDER BY s.OpenedAt` });
D('plat.cost', { title: 'Cloud & AI unit economics', mod: 'm00', db: 'platform',
  cols: 'Tenant:Tenant|InfraCost:Infra / month:cur0|AiCost:AI / month:cur0|Total:Total:cur0|Users:Active users:num|PerUser:Per active user:cur0|AnnualFee:ARR:cur0|CostPct:Cost % of ARR:pct',
  sql: `SELECT t.Name Tenant, c.InfraCost, c.AiCost, c.InfraCost+c.AiCost Total, u.Users, (c.InfraCost+c.AiCost)/NULLIF(u.Users,0) PerUser, t.AnnualFee, (c.InfraCost+c.AiCost)*12/NULLIF(t.AnnualFee,0) CostPct
        FROM plat.Tenant t JOIN plat.TenantCostMonthly c ON c.TenantId=t.TenantId AND c.MonthStart=(SELECT MAX(MonthStart) FROM plat.TenantCostMonthly)
        OUTER APPLY (SELECT COUNT(*) Users FROM plat.AppUser a WHERE a.TenantId=t.TenantId AND a.IsActive=1) u ORDER BY Total DESC` });
D('plat.adoption', { title: 'Module adoption', mod: 'm00', db: 'platform', snapshot: false,
  compute: async () => { const T = (await buildPlatformSnapshot()).tenants; const keys = Array.from({ length: 17 }, (_, i) => 'm' + String(i + 1).padStart(2, '0'));
    return { cols: ['tenant:Tenant', ...keys.map(k => `${k}:${k.slice(1)}:st`), 'rate:Adoption:pct'].join('|'),
      rows: T.map(t => { const r = { tenant: t.Name }; let en = 0, us = 0; keys.forEach(k => { const a = t.adoption.find(x => x.ModuleKey === k); r[k] = !a || !a.IsEnabled ? 'Off' : a.Used ? 'Used' : 'Idle'; if (a && a.IsEnabled) { en++; if (a.Used) us++; } }); r.rate = en ? us / en : null; return r; }) }; } });

/* ---------- tenant access review (m17) — platform users of the CURRENT tenant only ---------- */
D('risk.access', { title: 'Access review', mod: 'm17', db: 'platform',
  params: req => ({ tid: req.tenant ? req.tenant.TenantId : -1 }),
  cols: 'LoginName:Login:code|DisplayName:User|Roles:Roles|Scope:Data scope|MfaEnabled:MFA:bool|IsActive:Active:bool|LastLoginAt:Last login:dt|Failed30:Failed logins 30d:num|Flag:Review flag:st',
  sql: `SELECT u.LoginName, u.DisplayName, STRING_AGG(r.RoleKey, ', ') Roles,
          ISNULL((SELECT STRING_AGG(CONCAT(s.BranchCode, CASE WHEN s.CounterCode IS NOT NULL THEN ' · '+s.CounterCode ELSE '' END), ', ') FROM plat.UserScope s WHERE s.UserId=u.UserId), 'All branches') Scope,
          u.MfaEnabled, u.IsActive, u.LastLoginAt, (SELECT COUNT(*) FROM plat.AuthEvent e WHERE e.UserId=u.UserId AND e.EventType='LOGIN_FAIL' AND e.CreatedAt >= DATEADD(DAY,-30,SYSUTCDATETIME())) Failed30,
          CASE WHEN u.MfaEnabled=0 AND MAX(CASE WHEN r.RoleKey IN ('owner','accounts','hr') THEN 1 ELSE 0 END)=1 THEN 'Privileged without MFA' WHEN u.LastLoginAt < DATEADD(DAY,-60,SYSUTCDATETIME()) THEN 'Dormant 60d+' ELSE 'OK' END Flag
        FROM plat.AppUser u LEFT JOIN plat.UserRole ur ON ur.UserId=u.UserId LEFT JOIN plat.Role r ON r.RoleId=ur.RoleId
        WHERE u.TenantId=@tid GROUP BY u.UserId, u.LoginName, u.DisplayName, u.MfaEnabled, u.IsActive, u.LastLoginAt ORDER BY u.LoginName` });
D('risk.rolematrix', { title: 'Role × permission matrix', mod: 'm17', db: 'platform', snapshot: false,
  compute: async () => { const db = require('../../db/pool');
    const rows = await db.query(db.platformPool(), `SELECT r.RoleKey, rp.PermissionKey FROM plat.RolePermission rp JOIN plat.Role r ON r.RoleId=rp.RoleId WHERE r.IsPlatform=0`);
    const roles = [...new Set(rows.map(r => r.RoleKey))]; const perms = [...new Set(rows.map(r => r.PermissionKey))].sort();
    return { cols: ['perm:Permission:code', ...roles.map(r => `${r}:${r}:bool`)].join('|'),
      rows: perms.map(p => { const o = { perm: p }; roles.forEach(r => { o[r] = rows.some(x => x.RoleKey === r && x.PermissionKey === p); }); return o; }) }; } });
D('adm.roles', { title: 'Role & module mapping', mod: 'adm', db: 'platform',
  cols: 'RoleKey:Role:code|Name:Name|LevelCode:Level:code|ScopeType:Scope|Modules:Modules|DefaultCardsCsv:Default KPI cards',
  sql: `SELECT r.RoleKey, r.Name, r.LevelCode, r.ScopeType, (SELECT STRING_AGG(m.ModuleKey, ', ') WITHIN GROUP (ORDER BY m.ModuleKey) FROM plat.RoleModule m WHERE m.RoleId=r.RoleId) Modules, r.DefaultCardsCsv
        FROM plat.Role r ORDER BY r.LevelCode` });

module.exports = {};
