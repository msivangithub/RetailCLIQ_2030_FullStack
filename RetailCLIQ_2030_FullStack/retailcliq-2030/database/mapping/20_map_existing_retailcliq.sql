/* =====================================================================
   OPTIONAL — run the dashboard on an EXISTING RetailCLIQ / MyAccounts database
   ---------------------------------------------------------------------
   The API reads business data ONLY through the dash.vw_* adapter views and
   dash.usp_* procedures (database/tenant/12_tenant_views_procs.sql). To point
   a tenant at your production ERP database instead of the demo core.* tables:

     1. Provision the tenant DB normally (creates dash.* tables for KPIs,
        layouts, approvals, audit) — or create the dash schema inside the ERP DB.
     2. Replace the bodies of the views below so they read your production
        tables. Keep the column NAMES and TYPES exactly as listed.
     3. Run the acceptance checks: Governance › Acceptance tests (/s/adm:tests).

   HBS dates: MyAccounts stores many dates as integers
       HBS = (Year − 1950) × 416 + Month × 32 + Day
   Decode with dbo.ConvertHBSDate(@hbs) where available, or inline:
       DATEFROMPARTS(1950 + HBS / 416, (HBS % 416) / 32, HBS % 32)
   Encode a DATE (for SARGable filters on indexed HBS columns):
       (YEAR(@d) − 1950) * 416 + MONTH(@d) * 32 + DAY(@d)

   Table names below are the usual MyAccounts names — adjust the column
   names to your installation (they vary by version). Templates are
   commented out so this file is safe to run as-is.
   ===================================================================== */
SET NOCOUNT ON;
GO
IF OBJECT_ID('dash.fn_HbsToDate') IS NULL EXEC('CREATE FUNCTION dash.fn_HbsToDate(@h INT) RETURNS DATE AS BEGIN
  RETURN CASE WHEN @h IS NULL OR @h <= 0 THEN NULL ELSE DATEFROMPARTS(1950 + @h / 416, (@h % 416) / 32, @h % 32) END END');
GO
IF OBJECT_ID('dash.fn_DateToHbs') IS NULL EXEC('CREATE FUNCTION dash.fn_DateToHbs(@d DATE) RETURNS INT AS BEGIN
  RETURN (YEAR(@d) - 1950) * 416 + MONTH(@d) * 32 + DAY(@d) END');
GO

/* ---------- Branch (locations) ----------
CREATE OR ALTER VIEW dash.vw_Branch AS
SELECT l.LocationId AS BranchId, l.LocationCode AS BranchCode, l.LocationName AS Name, l.Area, l.Address1 AS Address, l.City,
       ISNULL(l.SellingAreaSqft, 3000) AS SqFt, dash.fn_HbsToDate(l.OpeningHBS) AS OpenedOn,
       'POS bill proxy' AS FootfallSource, CAST(NULL AS DATETIME2(0)) AS FootfallLastReadingAt,
       CAST(CASE WHEN DATEDIFF(MONTH, dash.fn_HbsToDate(l.OpeningHBS), GETDATE()) >= 13 THEN 1 ELSE 0 END AS BIT) AS IsComparable
FROM dbo.M_Location l WHERE l.IsActive = 1;
GO */

/* ---------- Item master (Itemmaster + view Itemproperties + Price_Master) ----------
CREATE OR ALTER VIEW dash.vw_Item AS
SELECT i.ItemId, i.ItemCode, i.ItemName, p.Brand, p.DivisionId, p.Division, pm.MRP AS Mrp, pm.CostRate, i.HSNCode AS Hsn, i.GSTPer / 100.0 AS GstRate,
       dash.fn_HbsToDate(i.CreatedHBS) AS CreatedOn
FROM dbo.Itemmaster i
JOIN dbo.Itemproperties p ON p.ItemId = i.ItemId                 -- view with Brand / Division attributes
OUTER APPLY (SELECT TOP 1 MRP, PurchaseRate AS CostRate FROM dbo.Price_Master x WHERE x.ItemId = i.ItemId ORDER BY x.EffectiveHBS DESC) pm
WHERE i.IsActive = 1;
GO */

/* ---------- Daily sales facts (aggregate of invoices; materialise for speed) ----------
   Recommended: keep the demo table core.SalesDaily and fill it nightly / every 5 minutes
   from production with a MERGE like dash.usp_RebuildSalesDaily, reading T_SalesInvoice.
CREATE OR ALTER VIEW dash.vw_SalesDaily AS
SELECT s.LocationId AS BranchId, dash.fn_HbsToDate(s.InvHBS) AS BizDate,
       SUM(s.GrossAmt) AS GrossSales, SUM(CASE WHEN s.TranType = 'SR' THEN s.NetAmt ELSE 0 END) AS ReturnsValue,
       SUM(CASE WHEN s.PayMode = 'CASH' THEN s.DiscAmt ELSE 0 END) AS CashDiscount, SUM(CASE WHEN s.PayMode <> 'CASH' THEN s.DiscAmt ELSE 0 END) AS CardDiscount,
       SUM(s.SchemeDisc) AS MarkdownValue, COUNT(DISTINCT CASE WHEN s.TranType = 'SI' THEN s.InvoiceNo END) AS Bills, SUM(s.Qty) AS Units,
       SUM(s.Qty * s.CostRate) AS Cogs, CAST(0 AS DECIMAL(18,2)) AS Shrinkage, CAST(NULL AS INT) AS Footfall,
       SUM(CASE WHEN s.IsB2B = 1 THEN s.NetAmt ELSE 0 END) AS KbSales, CAST(0 AS DECIMAL(18,2)) AS Commission
FROM dbo.T_SalesInvoice s GROUP BY s.LocationId, s.InvHBS;
GO */

/* ---------- Invoice header / lines ----------
CREATE OR ALTER VIEW dash.vw_SalesHeader AS
SELECT h.InvoiceId AS SalesId, h.InvoiceNo, h.LocationId AS BranchId, h.CounterNo AS CounterCode, h.UserName AS CashierLogin,
       DATEADD(MINUTE, h.InvMinutes, CAST(dash.fn_HbsToDate(h.InvHBS) AS DATETIME2(0))) AS InvoiceAt, dash.fn_HbsToDate(h.InvHBS) AS InvoiceDate,
       h.PartyId AS CustomerId, h.GrossAmt AS GrossAmount, h.DiscAmt AS DiscountAmount, h.NetAmt AS NetAmount, h.TaxAmt AS TaxAmount, h.PayMode AS PaymentMode,
       CASE WHEN h.IsCancelled = 1 THEN 'Voided' WHEN h.TranType = 'SR' THEN 'Returned' ELSE 'Completed' END AS Status, CAST(h.IsB2B AS BIT) AS IsB2B
FROM dbo.T_SalesInvoice h;
GO */

/* ---------- Stock position (InvTransaction + BR_InvTransaction) ----------
CREATE OR ALTER VIEW dash.vw_StockPosition AS
SELECT t.LocationId AS BranchId, t.ItemId, SUM(t.InQty - t.OutQty) AS OnHandQty, CAST(0 AS DECIMAL(18,3)) AS ReservedQty,
       SUM(CASE WHEN t.TranType = 'SI' AND t.TranHBS >= dash.fn_DateToHbs(DATEADD(DAY,-30,GETDATE())) THEN t.OutQty ELSE 0 END) AS Sold30Qty,
       dash.fn_HbsToDate(MAX(CASE WHEN t.TranType = 'SI' THEN t.TranHBS END)) AS LastSaleDate,
       dash.fn_HbsToDate(MIN(CASE WHEN t.InQty > 0 THEN t.TranHBS END)) AS FirstReceiptDate
FROM (SELECT LocationId, ItemId, TranType, TranHBS, InQty, OutQty FROM dbo.InvTransaction
      UNION ALL SELECT LocationId, ItemId, TranType, TranHBS, InQty, OutQty FROM dbo.BR_InvTransaction) t
GROUP BY t.LocationId, t.ItemId;
GO */

/* ---------- Ledgers & vouchers (T_AccountDetails, M_GeneralLedger, M_GroupLedger) ----------
CREATE OR ALTER VIEW dash.vw_Voucher AS
SELECT d.DetailId AS VoucherId, d.VoucherType, d.VoucherNo, dash.fn_HbsToDate(d.VoucherHBS) AS VoucherDate, d.LedgerId AS AccountId,
       g.LedgerName AS AccountName, gr.GroupName, gr.Nature, d.DrAmount AS Debit, d.CrAmount AS Credit, d.LocationId AS BranchId, d.Narration
FROM dbo.T_AccountDetails d JOIN dbo.M_GeneralLedger g ON g.LedgerId = d.LedgerId JOIN dbo.M_GroupLedger gr ON gr.GroupId = g.GroupId;
GO */

/* ---------- Party sub-ledger (customers 'C' / suppliers 'S') ----------
CREATE OR ALTER VIEW dash.vw_PartyTxn AS
SELECT d.DetailId AS TxnId, CASE WHEN gr.GroupName LIKE 'Sundry Debtors%' THEN 'C' ELSE 'S' END AS PartyType, d.LedgerId AS PartyId,
       dash.fn_HbsToDate(d.VoucherHBS) AS TxnDate, dash.fn_HbsToDate(d.DueHBS) AS DueDate, d.VoucherType AS DocType, d.VoucherNo AS DocNo, d.LocationId AS BranchId,
       d.GrossAmt AS Gross, d.DiscAmt AS Discount, d.TaxAmt AS Gst, d.DrAmount AS Debit, d.CrAmount AS Credit
FROM dbo.T_AccountDetails d JOIN dbo.M_GeneralLedger g ON g.LedgerId = d.LedgerId JOIN dbo.M_GroupLedger gr ON gr.GroupId = g.GroupId
WHERE gr.GroupName LIKE 'Sundry Debtors%' OR gr.GroupName LIKE 'Sundry Creditors%';
GO */

/* Views you will usually keep on the dashboard's own core.* tables until the
   ERP captures the data: footfall (sensors), service cases, WMS tasks, ESG,
   loyalty/consent, campaigns, approvals. Load them via your integration jobs. */
