/* =====================================================================
   TENANT database — configuration seed (idempotent).
   KPI definitions + default thresholds are synced from the API's
   KPI registry at provisioning time (server/scripts/provision-tenant.js),
   so formula text lives in ONE place (server/src/catalog/kpiRegistry.js).
   ===================================================================== */
SET NOCOUNT ON;
GO
MERGE dash.DashboardActionMapping AS t USING (VALUES
 (N'purchase.po.create',N'Purchase order / requisition',N'purchase.order.approve',N'Approval',N'purchase,owner',500000),
 (N'ai.reorder.execute',N'AI reorder recommendation',N'ai.recommendation.execute',N'Approval',N'purchase,owner',NULL),
 (N'inventory.adjust',N'Stock adjustment',N'inventory.adjust.approve',N'Approval',N'inventory,owner',50000),
 (N'inventory.transfer',N'Inter-branch transfer',N'inventory.transfer.approve',N'Approval',N'inventory,branch,owner',NULL),
 (N'pricing.override',N'Discount override',N'pricing.override.approve',N'Approval',N'branch,owner,specialist',25000),
 (N'pricing.markdown',N'Markdown / promotion',N'pricing.markdown.approve',N'Approval',N'specialist,owner',NULL),
 (N'sales.refund',N'Refund',N'sales.refund.approve',N'Approval',N'branch,owner',10000),
 (N'finance.payment.run',N'Payment run',N'finance.payment.approve',N'Approval',N'accounts,owner',NULL),
 (N'finance.journal',N'Journal entry',N'finance.journal.approve',N'Approval',N'accounts,owner',NULL),
 (N'marketing.campaign',N'Campaign spend',N'marketing.campaign.approve',N'Approval',N'crm,owner',100000),
 (N'payroll.run',N'Payroll run',N'payroll.run.approve',N'Approval',N'hr,owner',NULL),
 (N'platform.plan.upgrade',N'Tenant plan upgrade',N'platform.subscription.approve',N'Approval',N'licensee',NULL)
) AS s(ActionKey,Label,PermissionKey,ConfirmationLevel,ApproverRolesCsv,ApprovalLimit) ON t.ActionKey=s.ActionKey
WHEN MATCHED THEN UPDATE SET Label=s.Label,PermissionKey=s.PermissionKey,ConfirmationLevel=s.ConfirmationLevel,ApproverRolesCsv=s.ApproverRolesCsv,ApprovalLimit=s.ApprovalLimit
WHEN NOT MATCHED THEN INSERT(ActionKey,Label,PermissionKey,ConfirmationLevel,ApproverRolesCsv,ApprovalLimit) VALUES(s.ActionKey,s.Label,s.PermissionKey,s.ConfirmationLevel,s.ApproverRolesCsv,s.ApprovalLimit);
GO
MERGE dash.DashboardAlertRule AS t USING (VALUES
 (N'NET_SALES_BEHIND',N'NET_SALES',N'achievement < 88% for 2 days',N'Critical',240),
 (N'STOCKOUT_A_CLASS',N'STOCKOUT_SKUS',N'> 15 selling SKU-locations at <= 2 units',N'Critical',60),
 (N'VOID_SPIKE',N'VOID_RATE',N'counter void z-score > 3',N'Critical',30),
 (N'AR_IDLE_90',N'AR_TOTAL',N'dealer idle > 90 days with balance > 50,000',N'Warning',1440),
 (N'OTIF_DROP',N'SUPPLIER_OTIF',N'< 70% rolling 4 weeks',N'Warning',1440),
 (N'SLA_BREACH',N'SLA_BREACH_RATE',N'> 20% of due cases',N'Warning',60),
 (N'EINV_FAIL',N'EINV_FAILED',N'any IRN failure older than 1 hour',N'Critical',60),
 (N'SENSOR_STALE',N'FOOTFALL',N'no sensor reading for 60 minutes',N'Warning',60)
) AS s(RuleKey,KPIKey,ConditionText,Severity,CooldownMinutes) ON t.RuleKey=s.RuleKey
WHEN NOT MATCHED THEN INSERT(RuleKey,KPIKey,ConditionText,Severity,CooldownMinutes) VALUES(s.RuleKey,s.KPIKey,s.ConditionText,s.Severity,s.CooldownMinutes);
GO
/* Festival calendar used by the forecast model (edit per region) */
MERGE core.FestivalCalendar AS t USING (VALUES
 ('2024-11-01',N'Diwali',0.80,6),('2025-01-14',N'Sankranti',0.55,4),('2025-03-30',N'Ugadi',0.35,3),('2025-08-09',N'Raksha Bandhan',0.30,3),
 ('2025-10-02',N'Dussehra',0.60,6),('2025-10-20',N'Diwali',0.85,6),('2025-12-25',N'Year-end',0.22,5),('2026-01-14',N'Sankranti',0.55,4),
 ('2026-03-19',N'Ugadi',0.35,3),('2026-08-28',N'Raksha Bandhan',0.30,3),('2026-10-20',N'Dussehra',0.60,6),('2026-11-08',N'Diwali',0.85,6),
 ('2026-12-25',N'Year-end',0.22,5),('2027-01-14',N'Sankranti',0.55,4),('2027-03-08',N'Ugadi',0.35,3)
) AS s(FestDate,Name,Lift,WidthDays) ON t.FestDate=s.FestDate
WHEN MATCHED THEN UPDATE SET Name=s.Name, Lift=s.Lift, WidthDays=s.WidthDays
WHEN NOT MATCHED THEN INSERT(FestDate,Name,Lift,WidthDays) VALUES(s.FestDate,s.Name,s.Lift,s.WidthDays);
GO
