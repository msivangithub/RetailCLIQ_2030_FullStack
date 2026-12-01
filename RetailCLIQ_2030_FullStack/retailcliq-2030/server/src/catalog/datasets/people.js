'use strict';
/* SQL datasets — workforce & payroll, service, AI/agents, risk & audit, admin/governance. */
const { D } = require('./index');

/* ---------- workforce (m14) — classic Payroll View ---------- */
D('hr.attendance', { title: 'Attendance (30 days)', mod: 'm14',
  cols: 'EmpCode:Emp code:code|Name:Employee|Branch:Branch|Rostered:Rostered:num|Present:Present:num|Late:Late:num|Absent:Absent:num|WeekOff:Week off:num|Compliance:Compliance:pct|AvgLate:Avg late (min):num',
  sql: `SELECT e.EmpCode, e.Name, ISNULL(b.Name,'Head Office') Branch, SUM(CASE WHEN a.Status<>'W' THEN 1 ELSE 0 END) Rostered, SUM(CASE WHEN a.Status='P' THEN 1 ELSE 0 END) Present,
          SUM(CASE WHEN a.Status='L' THEN 1 ELSE 0 END) Late, SUM(CASE WHEN a.Status='A' THEN 1 ELSE 0 END) Absent, SUM(CASE WHEN a.Status='W' THEN 1 ELSE 0 END) WeekOff,
          SUM(CASE WHEN a.Status IN ('P','L') THEN 1.0 ELSE 0 END)/NULLIF(SUM(CASE WHEN a.Status<>'W' THEN 1 ELSE 0 END),0) Compliance, AVG(CASE WHEN a.Status='L' THEN a.LateMinutes*1.0 END) AvgLate
        FROM dash.vw_Employee e JOIN dash.vw_Attendance a ON a.EmployeeId=e.EmployeeId LEFT JOIN dash.vw_Branch b ON b.BranchId=e.BranchId
        WHERE e.IsActive=1 AND a.WorkDate > DATEADD(DAY,-30,@today) AND (e.BranchId IS NULL AND @all=1 OR $BR(e.BranchId)) GROUP BY e.EmpCode, e.Name, b.Name ORDER BY Compliance` });
D('hr.attendancedaily', { title: 'Attendance register (day-wise)', mod: 'm14', cols: 'WorkDate:Date:date|EmpCode:Emp code:code|Name:Employee|Status:Status:st|InTime:In|OutTime:Out|LateMinutes:Late (min):num',
  sql: `SELECT TOP 3000 a.WorkDate, e.EmpCode, e.Name, CASE a.Status WHEN 'P' THEN 'Present' WHEN 'L' THEN 'Late' WHEN 'A' THEN 'Absent' ELSE 'Week off' END Status,
          CONVERT(VARCHAR(5),a.InTime,108) InTime, CONVERT(VARCHAR(5),a.OutTime,108) OutTime, a.LateMinutes
        FROM dash.vw_Attendance a JOIN dash.vw_Employee e ON e.EmployeeId=a.EmployeeId WHERE a.WorkDate BETWEEN DATEADD(DAY,-6,@today) AND @today AND (e.BranchId IS NULL AND @all=1 OR $BR(e.BranchId))
        ORDER BY a.WorkDate DESC, e.Name` });
D('hr.payroll', { title: 'Payroll register', mod: 'm14', perm: 'payroll.compensation.view',
  cols: 'PayMonth:Month:date|EmpCode:Emp code:code|Name:Employee|Designation:Designation|Salary:Salary:cur0:pay|Overtime:Overtime:cur0:pay|Incentive:Incentive:cur0:pay|Gross:Gross:cur0:pay|Pf:PF:cur0:pay|Esi:ESI:cur0:pay|Pt:PT:cur0:pay|Lop:LOP:cur0:pay|Net:Net pay:cur0:pay',
  sql: `SELECT p.PayMonth, e.EmpCode, e.Name, e.Designation, p.Salary, p.Overtime, p.Incentive, p.Salary+p.Overtime+p.Incentive Gross, p.Pf, p.Esi, p.Pt, p.Lop,
          p.Salary+p.Overtime+p.Incentive-p.Pf-p.Esi-p.Pt-p.Lop Net
        FROM core.PayrollLine p JOIN dash.vw_Employee e ON e.EmployeeId=p.EmployeeId WHERE p.PayMonth=ISNULL(TRY_CAST(@f1 AS DATE),(SELECT MAX(PayMonth) FROM core.PayrollLine))
          AND (e.BranchId IS NULL AND @all=1 OR $BR(e.BranchId)) ORDER BY e.Name` });
D('hr.payrolltrend', { title: 'Payroll cost trend', mod: 'm14', perm: 'payroll.compensation.view', cols: 'PayMonth:Month:date|Salary:Salary:cur:pay|Overtime:Overtime:cur:pay|Incentive:Incentive:cur:pay|Heads:Employees:num',
  sql: `SELECT p.PayMonth, SUM(p.Salary) Salary, SUM(p.Overtime) Overtime, SUM(p.Incentive) Incentive, COUNT(*) Heads FROM core.PayrollLine p JOIN dash.vw_Employee e ON e.EmployeeId=p.EmployeeId
        WHERE (e.BranchId IS NULL AND @all=1 OR $BR(e.BranchId)) GROUP BY p.PayMonth ORDER BY p.PayMonth` });
D('hr.roster', { title: 'Roster (next 7 days)', mod: 'm14', cols: 'WorkDate:Date:date|Branch:Branch|Morning:Morning:num|General:General:num|Evening:Evening:num|Total:Staff:num|Expected:Expected bills:num|BillsPerStaff:Bills / staff:num|Flag:AI flag:st',
  sql: `;WITH r AS (SELECT r.WorkDate, e.BranchId, SUM(CASE WHEN r.ShiftCode='M' THEN 1 ELSE 0 END) Morning, SUM(CASE WHEN r.ShiftCode='G' THEN 1 ELSE 0 END) General, SUM(CASE WHEN r.ShiftCode='E' THEN 1 ELSE 0 END) Evening, SUM(CASE WHEN r.ShiftCode<>'Off' THEN 1 ELSE 0 END) Total
          FROM core.Roster r JOIN dash.vw_Employee e ON e.EmployeeId=r.EmployeeId WHERE r.WorkDate BETWEEN @today AND DATEADD(DAY,6,@today) AND e.BranchId IS NOT NULL AND $BR(e.BranchId) GROUP BY r.WorkDate, e.BranchId),
        h AS (SELECT BranchId, DATEPART(WEEKDAY,BizDate) Wd, AVG(Bills*1.0) Bills FROM dash.vw_SalesDaily WHERE BizDate > DATEADD(DAY,-56,@today) GROUP BY BranchId, DATEPART(WEEKDAY,BizDate))
        SELECT r.WorkDate, b.Name Branch, r.Morning, r.General, r.Evening, r.Total, CAST(h.Bills AS INT) Expected, CAST(h.Bills/NULLIF(r.Total,0) AS INT) BillsPerStaff,
          CASE WHEN h.Bills/NULLIF(r.Total,0) > 45 THEN 'Under-staffed' WHEN h.Bills/NULLIF(r.Total,0) < 15 THEN 'Over-staffed' ELSE 'OK' END Flag
        FROM r JOIN dash.vw_Branch b ON b.BranchId=r.BranchId LEFT JOIN h ON h.BranchId=r.BranchId AND h.Wd=DATEPART(WEEKDAY,r.WorkDate) ORDER BY r.WorkDate, b.Name` });
D('hr.productivity', { title: 'Employee productivity', mod: 'm14',
  cols: 'EmpCode:Emp code:code|Name:Employee|Branch:Branch|Sales:Attributed sales:cur|Bills:Bills:num|Atv:ATV:cur0|Attach:Attach rate:pct|SalesPerHour:Sales / hour:cur0',
  sql: `SELECT e.EmpCode, e.Name, b.Name Branch, s.Sales, s.Bills, s.Sales/NULLIF(s.Bills,0) Atv, s.AddOnBills*1.0/NULLIF(s.Bills,0) Attach,
          s.Sales/NULLIF((SELECT COUNT(*) FROM dash.vw_Attendance a WHERE a.EmployeeId=e.EmployeeId AND a.Status IN ('P','L') AND a.WorkDate >= s.MonthStart AND a.WorkDate < DATEADD(MONTH,1,s.MonthStart))*9.0,0) SalesPerHour
        FROM core.EmployeeSales s JOIN dash.vw_Employee e ON e.EmployeeId=s.EmployeeId JOIN dash.vw_Branch b ON b.BranchId=e.BranchId
        WHERE s.MonthStart=(SELECT MAX(MonthStart) FROM core.EmployeeSales) AND $BR(e.BranchId) ORDER BY s.Sales DESC` });
D('hr.exceptions', { title: 'HR exceptions', mod: 'm14', cols: 'Kind:Exception:st|EmpCode:Emp code:code|Name:Employee|Detail:Detail|WorkDate:Date:date',
  sql: `SELECT 'Missing punch' Kind, e.EmpCode, e.Name, 'Present without out-time' Detail, a.WorkDate FROM dash.vw_Attendance a JOIN dash.vw_Employee e ON e.EmployeeId=a.EmployeeId
          WHERE a.Status IN ('P','L') AND a.OutTime IS NULL AND a.WorkDate BETWEEN DATEADD(DAY,-7,@today) AND DATEADD(DAY,-1,@today) AND (e.BranchId IS NULL AND @all=1 OR $BR(e.BranchId))
        UNION ALL SELECT 'Long late', e.EmpCode, e.Name, CONCAT(a.LateMinutes,' minutes late'), a.WorkDate FROM dash.vw_Attendance a JOIN dash.vw_Employee e ON e.EmployeeId=a.EmployeeId
          WHERE a.Status='L' AND a.LateMinutes>45 AND a.WorkDate > DATEADD(DAY,-14,@today) AND (e.BranchId IS NULL AND @all=1 OR $BR(e.BranchId))
        UNION ALL SELECT 'Repeated absence', e.EmpCode, e.Name, CONCAT(COUNT(*),' absences in 30 days'), MAX(a.WorkDate) FROM dash.vw_Attendance a JOIN dash.vw_Employee e ON e.EmployeeId=a.EmployeeId
          WHERE a.Status='A' AND a.WorkDate > DATEADD(DAY,-30,@today) AND (e.BranchId IS NULL AND @all=1 OR $BR(e.BranchId)) GROUP BY e.EmpCode, e.Name HAVING COUNT(*)>=3
        ORDER BY WorkDate DESC` });

/* ---------- service (m15) ---------- */
const CASES = `SELECT c.CaseNo, c.CaseType, c.Reason, b.Name Branch, c.Channel, c.OpenedAt, c.SlaHours, c.Status, c.ResolvedAt, c.FirstContactResolved, c.Csat, c.Value,
          CAST(CASE WHEN c.Status<>'Resolved' AND DATEDIFF(HOUR,c.OpenedAt,SYSDATETIME())>c.SlaHours THEN 1 ELSE 0 END AS BIT) Breached, DATEDIFF(HOUR,c.OpenedAt,ISNULL(c.ResolvedAt,SYSDATETIME())) AgeHours
        FROM core.ServiceCase c JOIN dash.vw_Branch b ON b.BranchId=c.BranchId WHERE $BR(c.BranchId)`;
const CASECOLS = 'CaseNo:Case:code|CaseType:Type|Reason:Reason|Branch:Branch|Channel:Channel|OpenedAt:Opened:dt|SlaHours:SLA (h):num|AgeHours:Age (h):num|Breached:Breached:bool|Status:Status:st|Value:Value:cur0|Csat:CSAT:num';
D('svc.cases', { title: 'Service cases', mod: 'm15', cols: CASECOLS, sql: `${CASES} AND (@f1 IS NULL OR c.CaseType=@f1) ORDER BY c.OpenedAt DESC` });
D('svc.refunds', { title: 'Refund queue', mod: 'm15', cols: CASECOLS, sql: `${CASES} AND c.CaseType='Refund' AND c.Status<>'Resolved' ORDER BY c.OpenedAt` });
D('svc.returns', { title: 'Returns by reason', mod: 'm15', cols: 'Reason:Reason|Cases:Cases:num|Value:Value:cur|Branches:Branches:num',
  sql: `SELECT c.Reason, COUNT(*) Cases, SUM(c.Value) Value, COUNT(DISTINCT c.BranchId) Branches FROM core.ServiceCase c WHERE c.CaseType IN ('Return','Exchange','Refund') AND $BR(c.BranchId) GROUP BY c.Reason ORDER BY Cases DESC` });
D('svc.sla', { title: 'SLA by case type', mod: 'm15', cols: 'CaseType:Type|Cases:Cases:num|Open:Open:num|Breached:Breached:num|AvgHours:Avg resolution (h):dec|Fcr:FCR:pct|Csat:CSAT:dec',
  sql: `SELECT CaseType, COUNT(*) Cases, SUM(CASE WHEN Status<>'Resolved' THEN 1 ELSE 0 END) [Open], SUM(CASE WHEN Status<>'Resolved' AND DATEDIFF(HOUR,OpenedAt,SYSDATETIME())>SlaHours THEN 1 ELSE 0 END) Breached,
          AVG(CASE WHEN ResolvedAt IS NOT NULL THEN DATEDIFF(MINUTE,OpenedAt,ResolvedAt)/60.0 END) AvgHours, AVG(CAST(FirstContactResolved AS FLOAT)) Fcr, AVG(Csat*1.0) Csat
        FROM core.ServiceCase WHERE $BR(BranchId) GROUP BY CaseType` });

/* ---------- AI & agents (m16) ---------- */
D('ai.agents', { title: 'Agent activity', mod: 'm16', cols: 'StartedAt:Started:dt|AgentName:Agent|Domain:Domain|Status:Status:st|OutputText:Output|ApprovalNo:Approval:code|StepsJson:Steps:code',
  sql: `SELECT TOP 200 StartedAt, AgentName, Domain, Status, OutputText, ApprovalNo, StepsJson FROM dash.AgentRun ORDER BY StartedAt DESC` });
D('ai.feedback', { title: 'Insight feedback (30 days)', mod: 'm16', cols: 'InsightId:Insight:code|Ratings:Ratings:num|Useful:Useful %:pct',
  sql: `SELECT InsightId, COUNT(*) Ratings, AVG(CAST(Useful AS FLOAT)) Useful FROM dash.DashboardInsightFeedback WHERE CreatedAt >= DATEADD(DAY,-30,SYSUTCDATETIME()) GROUP BY InsightId ORDER BY Ratings DESC` });

/* ---------- risk, security & ESG (m17) ---------- */
D('risk.audit', { title: 'Audit trail', mod: 'm17', cols: 'CreatedAt:Time (UTC):dt|UserName:User|EventType:Event:st|WidgetKey:Widget:code|ActionKey:Action:code|EntityRef:Entity|Result:Result|CorrelationId:Correlation:code|Ip:IP:code',
  sql: `SELECT TOP 2000 CreatedAt, UserName, EventType, WidgetKey, ActionKey, EntityRef, Result, CorrelationId, Ip FROM dash.DashboardAuditLog WHERE (@f1 IS NULL OR EventType=@f1) ORDER BY CreatedAt DESC` });
D('risk.events', { title: 'Risk & anomaly alerts', mod: 'm17', cols: 'EventDate:Date:date|EventType:Alert|Subject:Subject|Severity:Severity:st|Exposure:Exposure:cur0|ModuleKey:Module:code|Status:Status:st',
  sql: `SELECT EventDate, EventType, Subject, Severity, Exposure, ModuleKey, Status FROM core.RiskEvent ORDER BY CASE Severity WHEN 'crit' THEN 0 WHEN 'warn' THEN 1 ELSE 2 END, EventDate DESC` });
D('risk.register', { title: 'Risk register', mod: 'm17', cols: 'RiskId:Id:code|Title:Risk|Area:Area|Likelihood:Likelihood:st|Impact:Impact:st|Control:Control|Owner:Owner|Status:Status:st',
  sql: `SELECT RiskId, Title, Area, Likelihood, Impact, Control, Owner, Status FROM core.RiskRegister ORDER BY RiskId` });
D('risk.incidents', { title: 'Incidents', mod: 'm17', cols: 'IncidentNo:Incident:code|Title:Title|Status:Status:st|OpenedOn:Opened:date|TimelineJson:Timeline:code',
  sql: `SELECT IncidentNo, Title, Status, OpenedOn, TimelineJson FROM core.Incident ORDER BY OpenedOn DESC` });
D('risk.esg', { title: 'ESG by branch (last month)', mod: 'm17', cols: 'Branch:Branch|Kwh:kWh:num|KwhPerSqft:kWh / sq.ft:dec|SolarShare:Solar share:pct|WasteKg:Waste (kg):num|PackagingKg:Packaging (kg):num',
  sql: `SELECT b.Name Branch, e.Kwh, e.Kwh/NULLIF(b.SqFt,0) KwhPerSqft, e.SolarShare, e.WasteKg, e.PackagingKg FROM core.EnergyMonthly e JOIN dash.vw_Branch b ON b.BranchId=e.BranchId
        WHERE e.MonthStart=(SELECT MAX(MonthStart) FROM core.EnergyMonthly) AND $BR(e.BranchId) ORDER BY KwhPerSqft DESC` });
D('risk.energytrend', { title: 'Energy trend', mod: 'm17', cols: 'MonthStart:Month:date|Kwh:kWh:num|SolarShare:Solar share:pct',
  sql: `SELECT MonthStart, SUM(Kwh) Kwh, AVG(SolarShare) SolarShare FROM core.EnergyMonthly WHERE $BR(BranchId) GROUP BY MonthStart ORDER BY MonthStart` });

/* ---------- governance / admin (adm) ---------- */
D('adm.widgets', { title: 'Widget catalogue', mod: 'adm', cols: 'WidgetKey:Widget:code|ModuleKey:Module:code|WidgetType:Type|ComponentKey:Component|KPIKey:KPI:code|DatasetKey:Dataset:code|PermissionKey:Permission:code|RefreshSeconds:Refresh (s):num|VersionNo:Ver:num|IsActive:Active:bool',
  sql: `SELECT WidgetKey, ModuleKey, WidgetType, ComponentKey, KPIKey, DatasetKey, PermissionKey, RefreshSeconds, VersionNo, IsActive FROM dash.DashboardWidgetMaster ORDER BY ModuleKey, WidgetKey` });
D('adm.alerts', { title: 'Alert rules', mod: 'adm', cols: 'RuleKey:Rule:code|KPIKey:KPI:code|ConditionText:Condition|Severity:Severity:st|CooldownMinutes:Cooldown (min):num|IsActive:Active:bool',
  sql: `SELECT AlertRuleId, RuleKey, KPIKey, ConditionText, Severity, CooldownMinutes, IsActive FROM dash.DashboardAlertRule ORDER BY RuleKey` });
D('adm.refresh', { title: 'Data refresh status', mod: 'adm', cols: 'SourceName:Source|RefreshSla:SLA|StartedAt:Started:dt|CompletedAt:Completed:dt|Status:Status:st|RowCnt:Rows:num|SourceWatermark:Watermark|ErrorCode:Error:code',
  sql: `SELECT r.SourceName, r.RefreshSla, r.StartedAt, r.CompletedAt, r.Status, r.RowCnt, r.SourceWatermark, r.ErrorCode FROM dash.DashboardRefreshLog r
        WHERE r.RefreshId IN (SELECT MAX(RefreshId) FROM dash.DashboardRefreshLog GROUP BY SourceName) ORDER BY r.SourceName` });
D('adm.actions', { title: 'Action mapping', mod: 'adm', cols: 'ActionKey:Action:code|Label:Label|PermissionKey:Permission:code|ConfirmationLevel:Confirmation|ApproverRolesCsv:Approver roles|ApprovalLimit:Limit:cur0|IsActive:Active:bool',
  sql: `SELECT ActionKey, Label, PermissionKey, ConfirmationLevel, ApproverRolesCsv, ApprovalLimit, IsActive FROM dash.DashboardActionMapping ORDER BY ActionKey` });
D('adm.schema', { title: 'Data model & source mapping', mod: 'adm', cols: 'SchemaName:Schema:code|ObjectName:Object:code|ObjectType:Type|Columns:Columns:num|Rows:Rows:num',
  sql: `SELECT s.name SchemaName, o.name ObjectName, CASE o.type WHEN 'U' THEN 'Table' WHEN 'V' THEN 'View (adapter)' WHEN 'P' THEN 'Procedure' WHEN 'FN' THEN 'Function' ELSE o.type_desc END ObjectType,
          (SELECT COUNT(*) FROM sys.columns c WHERE c.object_id=o.object_id) Columns, (SELECT SUM(p.rows) FROM sys.partitions p WHERE p.object_id=o.object_id AND p.index_id IN (0,1)) Rows
        FROM sys.objects o JOIN sys.schemas s ON s.schema_id=o.schema_id WHERE s.name IN ('core','dash') AND o.type IN ('U','V','P','FN') ORDER BY s.name, o.type, o.name` });

module.exports = {};
