'use strict';
/* SQL datasets — finance (classic Financials View) and tax & compliance. */
const { D } = require('./index');

const FY = `DATEFROMPARTS(CASE WHEN MONTH(@to)>=4 THEN YEAR(@to) ELSE YEAR(@to)-1 END,4,1)`;

D('fin.tb', { title: 'Trial balance', mod: 'm12',
  cols: 'GroupName:Group|Name:Ledger|Nature:Nature|Opening:Opening:cur|Debit:Debit:cur|Credit:Credit:cur|Closing:Closing:cur|DrCr:Dr/Cr:code',
  sql: `SELECT a.GroupName, a.Name, a.Nature, a.OpeningBalance Opening, ISNULL(SUM(v.Debit),0) Debit, ISNULL(SUM(v.Credit),0) Credit,
          a.OpeningBalance + ISNULL(SUM(v.Debit),0) - ISNULL(SUM(v.Credit),0) Closing,
          CASE WHEN a.OpeningBalance + ISNULL(SUM(v.Debit),0) - ISNULL(SUM(v.Credit),0) >= 0 THEN 'Dr' ELSE 'Cr' END DrCr
        FROM core.LedgerAccount a LEFT JOIN dash.vw_Voucher v ON v.AccountId=a.AccountId AND v.VoucherDate BETWEEN ${FY} AND @to
        GROUP BY a.AccountId, a.GroupName, a.Name, a.Nature, a.OpeningBalance ORDER BY a.Nature, a.GroupName, a.Name` });
D('fin.groups', { title: 'Account groups', mod: 'm12', cols: 'GroupName:Group|Nature:Nature|Ledgers:Ledgers:num|Debit:Debit (FY):cur|Credit:Credit (FY):cur|Closing:Closing:cur',
  sql: `;WITH x AS (SELECT a.AccountId, a.GroupName, a.Nature, a.OpeningBalance, ISNULL(SUM(v.Debit),0) Debit, ISNULL(SUM(v.Credit),0) Credit
          FROM core.LedgerAccount a LEFT JOIN dash.vw_Voucher v ON v.AccountId=a.AccountId AND v.VoucherDate BETWEEN ${FY} AND @to GROUP BY a.AccountId, a.GroupName, a.Nature, a.OpeningBalance)
        SELECT GroupName, Nature, COUNT(*) Ledgers, SUM(Debit) Debit, SUM(Credit) Credit, SUM(OpeningBalance+Debit-Credit) Closing FROM x GROUP BY GroupName, Nature ORDER BY Nature, GroupName` });
D('fin.vouchers', { title: 'Vouchers', mod: 'm12',
  cols: 'VoucherDate:Date:date|VoucherType:Type|VoucherNo:Voucher:code|AccountName:Ledger|GroupName:Group|Debit:Debit:cur0|Credit:Credit:cur0|Branch:Branch|Narration:Narration',
  sql: `SELECT TOP 3000 v.VoucherDate, v.VoucherType, v.VoucherNo, v.AccountName, v.GroupName, v.Debit, v.Credit, ISNULL(b.Name,'HO') Branch, v.Narration
        FROM dash.vw_Voucher v LEFT JOIN dash.vw_Branch b ON b.BranchId=v.BranchId
        WHERE v.VoucherDate BETWEEN @from AND @to AND (@f1 IS NULL OR v.GroupName=@f1) AND (@f2 IS NULL OR v.VoucherType=@f2) ORDER BY v.VoucherDate DESC, v.VoucherNo` });
D('fin.ledger', { title: 'Ledger statement', mod: 'm12',
  cols: 'VoucherDate:Date:date|VoucherType:Type|VoucherNo:Voucher:code|Narration:Narration|Debit:Debit:cur0|Credit:Credit:cur0|Balance:Balance:cur0',
  sql: `SELECT v.VoucherDate, v.VoucherType, v.VoucherNo, v.Narration, v.Debit, v.Credit,
          a.OpeningBalance + SUM(v.Debit-v.Credit) OVER(ORDER BY v.VoucherDate, v.VoucherId ROWS UNBOUNDED PRECEDING) Balance
        FROM dash.vw_Voucher v JOIN core.LedgerAccount a ON a.AccountId=v.AccountId
        WHERE CAST(v.AccountId AS NVARCHAR(20))=ISNULL(@id,'14') AND v.VoucherDate BETWEEN ${FY} AND @to ORDER BY v.VoucherDate DESC, v.VoucherId DESC` });
D('fin.ledgers', { title: 'Ledgers', mod: 'm12', cols: 'AccountId:Id:code|Name:Ledger|GroupName:Group|Nature:Nature|Closing:Closing:cur',
  sql: `SELECT a.AccountId, a.Name, a.GroupName, a.Nature, a.OpeningBalance + ISNULL((SELECT SUM(Debit-Credit) FROM dash.vw_Voucher v WHERE v.AccountId=a.AccountId AND v.VoucherDate<=@to),0) Closing
        FROM core.LedgerAccount a ORDER BY a.GroupName, a.Name` });
D('fin.bs', { title: 'Balance sheet', mod: 'm12', cols: 'Side:Side|GroupName:Group|Amount:Amount:cur',
  sql: `;WITH g AS (SELECT a.Nature, a.GroupName, SUM(a.OpeningBalance) + ISNULL(SUM(x.Net),0) Bal FROM core.LedgerAccount a
          OUTER APPLY (SELECT SUM(Debit-Credit) Net FROM dash.vw_Voucher v WHERE v.AccountId=a.AccountId AND v.VoucherDate<=@to) x GROUP BY a.Nature, a.GroupName)
        SELECT CASE WHEN Nature='Asset' THEN 'Assets' ELSE 'Liabilities & equity' END Side, GroupName, CASE WHEN Nature='Asset' THEN Bal ELSE -Bal END Amount FROM g WHERE Nature IN ('Asset','Liability','Equity')
        UNION ALL SELECT 'Liabilities & equity','Profit & Loss A/c (current year)', -SUM(Bal) FROM g WHERE Nature IN ('Income','Expense')
        UNION ALL SELECT 'Assets','Closing stock (at cost)', (SELECT SUM(sp.OnHandQty*i.CostRate) FROM dash.vw_StockPosition sp JOIN dash.vw_Item i ON i.ItemId=sp.ItemId)
        ORDER BY 1, 2` });
D('fin.bank', { title: 'Bank reconciliation', mod: 'm12',
  cols: 'TxnDate:Date:date|Description:Description|Amount:Amount:cur0|MatchStatus:Status:st|MatchConfidence:AI match %:num|VoucherNo:Suggested voucher:code',
  sql: `SELECT TxnDate, Description, Amount, MatchStatus, MatchConfidence, VoucherNo FROM core.BankStatementLine ORDER BY CASE WHEN MatchStatus='Matched' THEN 1 ELSE 0 END, TxnDate DESC` });
D('fin.close', { title: 'Month-end close checklist', mod: 'm12', cols: 'PeriodMonth:Period:date|Item:Item|Metric:Metric:num|Status:Status:st',
  sql: `SELECT PeriodMonth, Item, Metric, Status FROM core.CloseChecklist WHERE PeriodMonth=(SELECT MAX(PeriodMonth) FROM core.CloseChecklist)` });
D('fin.expenses', { title: 'Expenses by ledger (period)', mod: 'm12', cols: 'Name:Ledger|Amount:Amount:cur|Share:Share:pct',
  sql: `SELECT v.AccountName Name, SUM(v.Debit-v.Credit) Amount, SUM(v.Debit-v.Credit)/NULLIF(SUM(SUM(v.Debit-v.Credit)) OVER(),0) Share FROM dash.vw_Voucher v
        WHERE v.Nature='Expense' AND v.VoucherDate BETWEEN @from AND @to GROUP BY v.AccountName ORDER BY Amount DESC` });

/* ---------- tax (m13) ---------- */
D('tax.gst', { title: 'GST register (output tax by rate)', mod: 'm13',
  cols: 'GstRate:GST rate:pct|SupplyType:Supply|Invoices:Invoices:num|Taxable:Taxable value:cur|Cgst:CGST:cur|Sgst:SGST:cur|Total:Total tax:cur',
  sql: `SELECT l.GstRate, CASE WHEN h.IsB2B=1 THEN 'B2B' ELSE 'B2C' END SupplyType, COUNT(DISTINCT h.SalesId) Invoices, SUM(l.Amount/(1+l.GstRate)) Taxable,
          SUM(l.Amount - l.Amount/(1+l.GstRate))/2 Cgst, SUM(l.Amount - l.Amount/(1+l.GstRate))/2 Sgst, SUM(l.Amount - l.Amount/(1+l.GstRate)) Total
        FROM dash.vw_SalesLine l JOIN dash.vw_SalesHeader h ON h.SalesId=l.SalesId WHERE h.Status='Completed' AND h.InvoiceDate BETWEEN @from AND @to AND $BR(h.BranchId)
        GROUP BY l.GstRate, h.IsB2B ORDER BY l.GstRate, SupplyType` });
D('tax.returns', { title: 'GST returns filed', mod: 'm13', cols: 'PeriodMonth:Period:date|Gstr1FiledOn:GSTR-1 filed:date|Gstr3bFiledOn:GSTR-3B filed:date|TaxPaid:Tax paid:cur|IsLate:Late:bool',
  sql: `SELECT PeriodMonth, Gstr1FiledOn, Gstr3bFiledOn, TaxPaid, IsLate FROM core.GstReturn ORDER BY PeriodMonth DESC` });
D('tax.einv', { title: 'E-invoice status', mod: 'm13', cols: 'InvoiceNo:Invoice:code|InvoiceDate:Date:date|Customer:Customer|Value:Value:cur0|Irn:IRN:code|AckNo:Ack no:code|Status:Status:st|ErrorText:Error',
  sql: `SELECT e.InvoiceNo, e.InvoiceDate, c.Name Customer, e.Value, LEFT(e.Irn,18)+'…' Irn, e.AckNo, e.Status, e.ErrorText FROM core.EInvoice e LEFT JOIN dash.vw_Customer c ON c.CustomerId=e.CustomerId
        ORDER BY CASE WHEN e.Status='Failed' THEN 0 ELSE 1 END, e.InvoiceDate DESC` });
D('tax.ewb', { title: 'E-way bills', mod: 'm13', cols: 'EwbNo:EWB no:code|DocNo:Document:code|VehicleNo:Vehicle:code|DistanceKm:Km:num|ValidUntil:Valid until:dt|HoursLeft:Hours left:num|Risk:Risk:st',
  sql: `SELECT EwbNo, DocNo, VehicleNo, DistanceKm, ValidUntil, DATEDIFF(HOUR,SYSDATETIME(),ValidUntil) HoursLeft,
          CASE WHEN ValidUntil < SYSDATETIME() THEN 'Expired' WHEN ValidUntil < DATEADD(HOUR,24,SYSDATETIME()) THEN 'Expiring' ELSE 'OK' END Risk FROM core.EWayBill ORDER BY ValidUntil` });
D('tax.itc', { title: 'ITC reconciliation (books vs GSTR-2B)', mod: 'm13', cols: 'Supplier:Supplier|Gstin:GSTIN:code|PeriodMonth:Period:date|ItcBooks:ITC books:cur0|Itc2B:ITC 2B:cur0|Diff:Difference:cur0|Note:Note',
  sql: `SELECT s.Name Supplier, s.Gstin, r.PeriodMonth, r.ItcBooks, r.Itc2B, r.ItcBooks-r.Itc2B Diff, r.Note FROM core.ItcRecon r JOIN dash.vw_Supplier s ON s.SupplierId=r.SupplierId ORDER BY ABS(r.ItcBooks-r.Itc2B) DESC` });
D('tax.calendar', { title: 'Compliance calendar', mod: 'm13', cols: 'DueDate:Due:date|Obligation:Obligation|Jurisdiction:Jurisdiction|Owner:Owner|DaysLeft:Days left:num|Status:Status:st',
  sql: `SELECT DueDate, Obligation, Jurisdiction, Owner, DATEDIFF(DAY,@today,DueDate) DaysLeft, Status FROM core.ComplianceCalendar WHERE DueDate >= DATEADD(DAY,-15,@today) ORDER BY DueDate` });

module.exports = {};
