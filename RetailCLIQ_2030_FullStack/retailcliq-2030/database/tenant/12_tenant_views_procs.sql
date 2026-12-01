/* =====================================================================
   TENANT database — adapter views + stored procedures.
   The API reads transactional domains ONLY through dash.vw_* views and
   dash.usp_* procedures. To run on an existing RetailCLIQ database,
   replace the view bodies (see database/mapping/20_map_existing_retailcliq.sql);
   the API, KPIs and React app stay unchanged.
   ===================================================================== */
SET NOCOUNT ON;
GO
CREATE OR ALTER VIEW dash.vw_Branch AS
SELECT BranchId, BranchCode, Name, Area, Address, City, SqFt, OpenedOn, FootfallSource, FootfallLastReadingAt,
       CAST(CASE WHEN DATEDIFF(MONTH, OpenedOn, CAST(SYSDATETIME() AS DATE)) >= 13 THEN 1 ELSE 0 END AS BIT) AS IsComparable
FROM core.Branch WHERE IsActive = 1;
GO
CREATE OR ALTER VIEW dash.vw_Item AS
SELECT i.ItemId, i.ItemCode, i.ItemName, i.Brand, i.DivisionId, d.Name AS Division, i.Mrp, i.CostRate, i.Hsn, i.GstRate, i.CreatedOn
FROM core.Item i JOIN core.Division d ON d.DivisionId = i.DivisionId WHERE i.IsActive = 1;
GO
CREATE OR ALTER VIEW dash.vw_SalesDaily AS
SELECT BranchId, BizDate, GrossSales, ReturnsValue, CashDiscount, CardDiscount, MarkdownValue, Bills, Units, Cogs, Shrinkage, Footfall, KbSales, Commission
FROM core.SalesDaily;
GO
CREATE OR ALTER VIEW dash.vw_SalesHeader AS
SELECT SalesId, InvoiceNo, BranchId, CounterCode, CashierLogin, InvoiceAt, CAST(InvoiceAt AS DATE) AS InvoiceDate, CustomerId,
       GrossAmount, DiscountAmount, NetAmount, TaxAmount, PaymentMode, Status, IsB2B
FROM core.SalesHeader;
GO
CREATE OR ALTER VIEW dash.vw_SalesLine AS
SELECT SalesId, LineNo, ItemId, Qty, Rate, Amount, GstRate, CostRate FROM core.SalesLine;
GO
CREATE OR ALTER VIEW dash.vw_StockPosition AS
SELECT BranchId, ItemId, OnHandQty, ReservedQty, Sold30Qty, LastSaleDate, FirstReceiptDate FROM core.StockPosition;
GO
CREATE OR ALTER VIEW dash.vw_StockLedger AS
SELECT EntryId, BranchId, ItemId, EntryDate, DocType, DocNo, Party, InQty, OutQty FROM core.StockLedger;
GO
CREATE OR ALTER VIEW dash.vw_Customer AS
SELECT c.CustomerId, c.CustomerCode, c.Name, c.CustomerType, c.Location, c.Mobile, c.Email, c.Gstin, c.CreditLimit, c.LoyaltyPoints, c.HomeBranchId,
       c.SmsConsent, c.WhatsAppConsent, c.EmailConsent, c.CreatedOn,
       r.LastPurchaseDate, r.Visits12m, r.Value12m, r.ChurnScore, r.Segment
FROM core.Customer c LEFT JOIN core.CustomerRfm r ON r.CustomerId = c.CustomerId;
GO
CREATE OR ALTER VIEW dash.vw_Supplier AS
SELECT SupplierId, SupplierCode, Name, SupplierType, City, Mobile, Email, Gstin, LeadDays, MainDivisionId, CreatedOn FROM core.Supplier;
GO
CREATE OR ALTER VIEW dash.vw_PartyBalance AS
SELECT PartyType, PartyId, SUM(Debit) - SUM(Credit) AS Balance, MAX(TxnDate) AS LastTxnDate,
       SUM(CASE WHEN DocType IN ('Sales Invoice','Purchase Invoice') THEN 1 ELSE 0 END) AS Bills,
       SUM(CASE WHEN DocType IN ('Receipt','Payment') THEN 1 ELSE 0 END) AS Receipts,
       SUM(CASE WHEN DocType IN ('Credit Note','Debit Note') THEN 1 ELSE 0 END) AS Returns
FROM core.PartyTxn GROUP BY PartyType, PartyId;
GO
CREATE OR ALTER VIEW dash.vw_PartyTxn AS
SELECT TxnId, PartyType, PartyId, TxnDate, DueDate, DocType, DocNo, BranchId, Gross, Discount, Gst, Debit, Credit FROM core.PartyTxn;
GO
CREATE OR ALTER VIEW dash.vw_Employee AS
SELECT EmployeeId, EmpCode, Name, BranchId, Department, Designation, Section, ShiftCode, EmploymentType, MonthlySalary, JoinDate, LoginName, IsActive, ExitDate FROM core.Employee;
GO
CREATE OR ALTER VIEW dash.vw_Attendance AS
SELECT EmployeeId, WorkDate, Status, InTime, OutTime, LateMinutes FROM core.Attendance;
GO
CREATE OR ALTER VIEW dash.vw_Voucher AS
SELECT v.VoucherId, v.VoucherType, v.VoucherNo, v.VoucherDate, v.AccountId, a.Name AS AccountName, a.GroupName, a.Nature, v.Debit, v.Credit, v.BranchId, v.Narration
FROM core.Voucher v JOIN core.LedgerAccount a ON a.AccountId = v.AccountId;
GO
CREATE OR ALTER VIEW dash.vw_PurchaseOrder AS
SELECT po.PoId, po.PoNo, po.SupplierId, s.Name AS SupplierName, po.BranchId, po.PoDate, po.DueDate,
       SUM(l.OrderedQty) AS OrderedQty, SUM(l.ReceivedQty) AS ReceivedQty, COUNT(*) AS Lines,
       SUM((l.OrderedQty - l.ReceivedQty) * l.Rate) AS OpenValue, SUM(l.OrderedQty * l.Rate) AS PoValue,
       CASE WHEN SUM(l.ReceivedQty) >= SUM(l.OrderedQty) THEN 'Closed'
            WHEN po.DueDate < CAST(SYSDATETIME() AS DATE) THEN 'Overdue'
            WHEN SUM(l.ReceivedQty) > 0 THEN 'Partially received' ELSE 'Open' END AS Status
FROM core.PurchaseOrder po JOIN core.Supplier s ON s.SupplierId = po.SupplierId JOIN core.PurchaseOrderLine l ON l.PoId = po.PoId
GROUP BY po.PoId, po.PoNo, po.SupplierId, s.Name, po.BranchId, po.PoDate, po.DueDate;
GO

/* ---------------- procedures ---------------- */
CREATE OR ALTER PROCEDURE dash.usp_SalesFacts @From DATE, @To DATE, @BranchCsv NVARCHAR(MAX) = NULL
AS
BEGIN
  SET NOCOUNT ON;
  SELECT d.BranchId, d.BizDate, d.GrossSales, d.ReturnsValue, d.CashDiscount, d.CardDiscount, d.MarkdownValue, d.Bills, d.Units, d.Cogs, d.Shrinkage,
         d.Footfall, d.KbSales, d.Commission
  FROM dash.vw_SalesDaily d
  WHERE d.BizDate BETWEEN @From AND @To
    AND (@BranchCsv IS NULL OR d.BranchId IN (SELECT TRY_CAST(value AS INT) FROM STRING_SPLIT(@BranchCsv, ',')))
  ORDER BY d.BizDate, d.BranchId;
END
GO
CREATE OR ALTER PROCEDURE dash.usp_StockStats @BranchCsv NVARCHAR(MAX) = NULL, @AsOf DATE = NULL
AS
BEGIN
  SET NOCOUNT ON;
  SET @AsOf = ISNULL(@AsOf, CAST(SYSDATETIME() AS DATE));
  SELECT i.ItemId, i.ItemCode, i.ItemName, i.Brand, i.Division, i.Mrp, i.CostRate,
         SUM(sp.OnHandQty) AS OnHand, SUM(sp.ReservedQty) AS Reserved, SUM(sp.Sold30Qty) AS Sold30,
         MAX(sp.LastSaleDate) AS LastSaleDate, MIN(sp.FirstReceiptDate) AS FirstReceiptDate,
         DATEDIFF(DAY, MIN(sp.FirstReceiptDate), @AsOf) AS AgeDays,
         DATEDIFF(DAY, ISNULL(MAX(sp.LastSaleDate), MIN(sp.FirstReceiptDate)), @AsOf) AS DaysSinceSale,
         SUM(CASE WHEN sp.OnHandQty <= 2 AND sp.Sold30Qty > 0 THEN 1 ELSE 0 END) AS StockoutLocations,
         SUM(CASE WHEN sp.OnHandQty <= 2 AND sp.Sold30Qty > 0 THEN sp.Sold30Qty / 30.0 * i.Mrp * 0.93 * 7 ELSE 0 END) AS LostSalesWeek
  FROM dash.vw_StockPosition sp JOIN dash.vw_Item i ON i.ItemId = sp.ItemId
  WHERE (@BranchCsv IS NULL OR sp.BranchId IN (SELECT TRY_CAST(value AS INT) FROM STRING_SPLIT(@BranchCsv, ',')))
  GROUP BY i.ItemId, i.ItemCode, i.ItemName, i.Brand, i.Division, i.Mrp, i.CostRate;
END
GO
CREATE OR ALTER PROCEDURE dash.usp_TransferCandidates
AS
BEGIN
  SET NOCOUNT ON;
  ;WITH r AS (
    SELECT sp.ItemId, sp.BranchId, sp.OnHandQty, sp.Sold30Qty,
           ROW_NUMBER() OVER(PARTITION BY sp.ItemId ORDER BY sp.OnHandQty DESC) AS rnMax,
           ROW_NUMBER() OVER(PARTITION BY sp.ItemId ORDER BY sp.OnHandQty ASC)  AS rnMin
    FROM dash.vw_StockPosition sp)
  SELECT i.ItemId, i.ItemCode, i.ItemName, i.Brand, i.CostRate,
         src.BranchId AS FromBranchId, src.OnHandQty AS FromQty, dst.BranchId AS ToBranchId, dst.OnHandQty AS ToQty, dst.Sold30Qty AS ToSold30,
         CAST(ROUND((src.OnHandQty - dst.OnHandQty) / 3.0, 0) AS INT) AS Qty,
         CASE WHEN dst.Sold30Qty > 0 THEN dst.OnHandQty / (dst.Sold30Qty / 30.0) ELSE NULL END AS DestCoverDays
  FROM r src JOIN r dst ON dst.ItemId = src.ItemId AND dst.rnMin = 1
  JOIN dash.vw_Item i ON i.ItemId = src.ItemId
  WHERE src.rnMax = 1 AND dst.OnHandQty <= 3 AND dst.Sold30Qty > 0 AND (src.OnHandQty - dst.OnHandQty) / 3.0 > 5
    AND src.BranchId <> dst.BranchId;
END
GO
/* Rebuild daily aggregates from invoice-level data (keeps Footfall which comes from sensors) */
CREATE OR ALTER PROCEDURE dash.usp_RebuildSalesDaily @From DATE, @To DATE
AS
BEGIN
  SET NOCOUNT ON;
  ;WITH h AS (
    SELECT h.BranchId, CAST(h.InvoiceAt AS DATE) AS BizDate,
           SUM(CASE WHEN h.Status <> 'Voided' THEN h.GrossAmount ELSE 0 END) AS Gross,
           SUM(CASE WHEN h.Status = 'Returned' THEN h.NetAmount ELSE 0 END) AS Returns,
           SUM(CASE WHEN h.Status <> 'Voided' AND h.PaymentMode = 'Cash' THEN h.DiscountAmount ELSE 0 END) AS CashDisc,
           SUM(CASE WHEN h.Status <> 'Voided' AND h.PaymentMode <> 'Cash' THEN h.DiscountAmount ELSE 0 END) AS CardDisc,
           SUM(CASE WHEN h.Status = 'Completed' THEN 1 ELSE 0 END) AS Bills
    FROM core.SalesHeader h WHERE CAST(h.InvoiceAt AS DATE) BETWEEN @From AND @To GROUP BY h.BranchId, CAST(h.InvoiceAt AS DATE)),
  l AS (
    SELECT h.BranchId, CAST(h.InvoiceAt AS DATE) AS BizDate, SUM(l.Qty) AS Units, SUM(l.Qty * l.CostRate) AS Cogs,
           SUM(CASE WHEN l.Rate < i.Mrp * 0.9 THEN (i.Mrp - l.Rate) * l.Qty ELSE 0 END) AS Markdown
    FROM core.SalesHeader h JOIN core.SalesLine l ON l.SalesId = h.SalesId JOIN core.Item i ON i.ItemId = l.ItemId
    WHERE h.Status = 'Completed' AND CAST(h.InvoiceAt AS DATE) BETWEEN @From AND @To GROUP BY h.BranchId, CAST(h.InvoiceAt AS DATE))
  MERGE core.SalesDaily AS t
  USING (SELECT h.BranchId, h.BizDate, h.Gross, h.Returns, h.CashDisc, h.CardDisc, ISNULL(l.Markdown,0) AS Markdown, h.Bills, ISNULL(l.Units,0) AS Units, ISNULL(l.Cogs,0) AS Cogs
         FROM h LEFT JOIN l ON l.BranchId = h.BranchId AND l.BizDate = h.BizDate) AS s
  ON t.BranchId = s.BranchId AND t.BizDate = s.BizDate
  WHEN MATCHED THEN UPDATE SET GrossSales = s.Gross, ReturnsValue = s.Returns, CashDiscount = s.CashDisc, CardDiscount = s.CardDisc,
       MarkdownValue = s.Markdown, Bills = s.Bills, Units = s.Units, Cogs = s.Cogs, Shrinkage = s.Gross * 0.008
  WHEN NOT MATCHED THEN INSERT(BranchId,BizDate,GrossSales,ReturnsValue,CashDiscount,CardDiscount,MarkdownValue,Bills,Units,Cogs,Shrinkage,Footfall)
       VALUES(s.BranchId,s.BizDate,s.Gross,s.Returns,s.CashDisc,s.CardDisc,s.Markdown,s.Bills,s.Units,s.Cogs,s.Gross*0.008,CAST(s.Bills*2.9 AS INT));
END
GO
/* Recency / frequency / value + churn score from the last 12 months of invoices */
CREATE OR ALTER PROCEDURE dash.usp_RefreshCustomerRfm @AsOf DATE = NULL
AS
BEGIN
  SET NOCOUNT ON;
  SET @AsOf = ISNULL(@AsOf, CAST(SYSDATETIME() AS DATE));
  ;WITH s AS (
    SELECT CustomerId, MAX(CAST(InvoiceAt AS DATE)) AS LastPurchase, COUNT(*) AS Visits, SUM(NetAmount) AS Value
    FROM core.SalesHeader WHERE CustomerId IS NOT NULL AND Status = 'Completed' AND InvoiceAt >= DATEADD(MONTH,-12,@AsOf) GROUP BY CustomerId),
  x AS (SELECT s.*, DATEDIFF(DAY, s.LastPurchase, @AsOf) AS RecencyDays,
               CASE WHEN DATEDIFF(DAY, s.LastPurchase, @AsOf) * 1.0 / ((365.0 / s.Visits) * 3.2) > 1 THEN 1.0
                    ELSE DATEDIFF(DAY, s.LastPurchase, @AsOf) * 1.0 / ((365.0 / s.Visits) * 3.2) END AS Churn FROM s)
  MERGE core.CustomerRfm AS t
  USING (SELECT CustomerId, LastPurchase, Visits, Value, Churn,
                CASE WHEN Churn > .85 AND Visits >= 9 THEN 'At Risk (high value)' WHEN Churn > .75 THEN 'Hibernating'
                     WHEN RecencyDays <= 30 AND Visits >= 10 THEN 'Champions' WHEN RecencyDays <= 60 AND Visits >= 6 THEN 'Loyal'
                     WHEN RecencyDays <= 45 AND Visits <= 3 THEN 'New / Promising' ELSE 'Need Attention' END AS Seg FROM x) AS s
  ON t.CustomerId = s.CustomerId
  WHEN MATCHED THEN UPDATE SET LastPurchaseDate = s.LastPurchase, Visits12m = s.Visits, Value12m = s.Value, ChurnScore = s.Churn, Segment = s.Seg, RefreshedAt = SYSUTCDATETIME()
  WHEN NOT MATCHED THEN INSERT(CustomerId,LastPurchaseDate,Visits12m,Value12m,ChurnScore,Segment) VALUES(s.CustomerId,s.LastPurchase,s.Visits,s.Value,s.Churn,s.Seg);
END
GO
CREATE OR ALTER PROCEDURE dash.usp_ReceivableAgeing @AsOf DATE = NULL
AS
BEGIN
  SET NOCOUNT ON;
  SET @AsOf = ISNULL(@AsOf, CAST(SYSDATETIME() AS DATE));
  SELECT c.CustomerId, c.Name, c.CustomerType, c.CreditLimit, b.Balance, b.LastTxnDate, DATEDIFF(DAY, b.LastTxnDate, @AsOf) AS IdleDays,
         CASE WHEN DATEDIFF(DAY,b.LastTxnDate,@AsOf) <= 30 THEN '0-30' WHEN DATEDIFF(DAY,b.LastTxnDate,@AsOf) <= 60 THEN '31-60'
              WHEN DATEDIFF(DAY,b.LastTxnDate,@AsOf) <= 90 THEN '61-90' WHEN DATEDIFF(DAY,b.LastTxnDate,@AsOf) <= 180 THEN '91-180' ELSE '180+' END AS Bucket
  FROM dash.vw_PartyBalance b JOIN dash.vw_Customer c ON c.CustomerId = b.PartyId
  WHERE b.PartyType = 'C' AND b.Balance > 0;
END
GO
