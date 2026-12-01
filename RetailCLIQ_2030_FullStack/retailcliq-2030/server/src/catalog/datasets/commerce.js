'use strict';
/* SQL datasets — sales, store operations, pricing, customer, marketing, message centre. */
const { D } = require('./index');

/* ---------- sales (m03) ---------- */
D('sales.register', { title: 'Sales register', mod: 'm03', limit: 3000,
  cols: 'InvoiceNo:Invoice:code|InvoiceAt:Date & time:dt|Branch:Branch|CounterCode:Counter:code|Customer:Customer|Mobile:Mobile::pii|Units:Units:num|GrossAmount:Gross:cur0|DiscountAmount:Discount:cur0|NetAmount:Net:cur0|TaxAmount:Tax:cur0|PaymentMode:Payment|Status:Status:st|IsB2B:B2B:bool',
  sql: `SELECT TOP 5000 h.SalesId, h.InvoiceNo, h.InvoiceAt, b.Name AS Branch, h.CounterCode, ISNULL(c.Name,'Walk-in') AS Customer, c.Mobile,
          (SELECT SUM(Qty) FROM dash.vw_SalesLine l WHERE l.SalesId=h.SalesId) AS Units, h.GrossAmount, h.DiscountAmount, h.NetAmount, h.TaxAmount, h.PaymentMode, h.Status, h.IsB2B
        FROM dash.vw_SalesHeader h JOIN dash.vw_Branch b ON b.BranchId=h.BranchId LEFT JOIN dash.vw_Customer c ON c.CustomerId=h.CustomerId
        WHERE h.InvoiceDate BETWEEN @from AND @to AND $BR(h.BranchId) AND (@f1 IS NULL OR h.Status=@f1) ORDER BY h.InvoiceAt DESC` });
D('sales.invoice', { title: 'Invoice lines', mod: 'm03',
  cols: 'LineNo:#:num|ItemCode:Item code:code|ItemName:Item|Division:Division|Qty:Qty:num|Mrp:MRP:cur0|Rate:Rate:cur0|Amount:Amount:cur0|GstRate:GST %:pct|Tax:Tax (incl.):cur0',
  sql: `SELECT l.LineNo, i.ItemCode, i.ItemName, i.Division, l.Qty, i.Mrp, l.Rate, l.Amount, l.GstRate, l.Amount - l.Amount/(1+l.GstRate) AS Tax
        FROM dash.vw_SalesLine l JOIN dash.vw_Item i ON i.ItemId=l.ItemId JOIN dash.vw_SalesHeader h ON h.SalesId=l.SalesId
        WHERE (h.InvoiceNo=@id OR CAST(h.SalesId AS NVARCHAR(20))=@id) AND $BR(h.BranchId) ORDER BY l.LineNo` });
D('sales.orders', { title: 'Online & marketplace orders', mod: 'm03',
  cols: 'OrderNo:Order:code|Channel:Channel|OrderDate:Date:date|Customer:Customer|Items:Items:num|OrderValue:Value:cur0|PaymentType:Payment|Status:Status:st|Carrier:Carrier|Awb:AWB:code|PromisedBy:Promised:date|Breach:SLA breach:bool',
  sql: `SELECT o.OrderNo, o.Channel, o.OrderDate, ISNULL(c.Name,'Guest') AS Customer, o.Items, o.OrderValue, o.PaymentType, o.Status, o.Carrier, o.Awb, o.PromisedBy,
          CAST(CASE WHEN o.Status NOT IN ('Delivered','Dispatched','Cancelled','RTO') AND o.PromisedBy < @today THEN 1 ELSE 0 END AS BIT) AS Breach
        FROM core.OnlineOrder o LEFT JOIN dash.vw_Customer c ON c.CustomerId=o.CustomerId WHERE o.OrderDate BETWEEN DATEADD(DAY,-30,@to) AND @to ORDER BY o.OrderDate DESC` });
D('sales.orderfunnel', { title: 'Order status funnel', mod: 'm03', cols: 'Status:Status|Orders:Orders:num|Value:Value:cur',
  sql: `SELECT Status, COUNT(*) Orders, SUM(OrderValue) Value FROM core.OnlineOrder WHERE OrderDate BETWEEN DATEADD(DAY,-30,@to) AND @to GROUP BY Status ORDER BY Orders DESC` });
D('sales.channelrecon', { title: 'Channel reconciliation', mod: 'm03',
  cols: 'Channel:Channel|Net:Booked sales:cur|Commission:Commission:cur|Fees:Fees:cur|Expected:Expected settlement:cur|Settled:Settled:cur|Pending:Difference:cur',
  sql: `SELECT Channel, SUM(NetSales) Net, SUM(NetSales*CommissionPct) Commission, SUM(NetSales*FeePct) Fees, SUM(NetSales*(1-CommissionPct-FeePct)) Expected, SUM(Settled) Settled,
          SUM(NetSales*(1-CommissionPct-FeePct)) - SUM(Settled) Pending FROM core.ChannelDaily WHERE BizDate BETWEEN @from AND @to GROUP BY Channel` });
/* classic Sales View — Summary / Attribute / MRP-wise (f1 = group by) */
D('sales.summary', { title: 'Sales summary', mod: 'm03',
  cols: 'Grp:Group|Bills:Bills:num|Qty:Qty:num|Gross:Gross:cur|Discount:Discount:cur|Net:Net:cur|Tax:Tax:cur|Abv:ABV:cur0|Share:Share:pct',
  sql: `;WITH x AS (SELECT CASE ISNULL(@f1,'Branch') WHEN 'Date' THEN CONVERT(NVARCHAR(10),h.InvoiceDate,23) WHEN 'Counter' THEN CONCAT(b.Name,' · ',h.CounterCode) WHEN 'Payment' THEN h.PaymentMode ELSE b.Name END AS Grp,
          h.SalesId, h.GrossAmount, h.DiscountAmount, h.NetAmount, h.TaxAmount, (SELECT SUM(Qty) FROM dash.vw_SalesLine l WHERE l.SalesId=h.SalesId) Qty
        FROM dash.vw_SalesHeader h JOIN dash.vw_Branch b ON b.BranchId=h.BranchId WHERE h.Status='Completed' AND h.InvoiceDate BETWEEN @from AND @to AND $BR(h.BranchId))
        SELECT Grp, COUNT(*) Bills, SUM(Qty) Qty, SUM(GrossAmount) Gross, SUM(DiscountAmount) Discount, SUM(NetAmount) Net, SUM(TaxAmount) Tax, SUM(NetAmount)/NULLIF(COUNT(*),0) Abv,
          SUM(NetAmount)/NULLIF(SUM(SUM(NetAmount)) OVER(),0) Share FROM x GROUP BY Grp ORDER BY CASE WHEN @f1='Date' THEN Grp END DESC, Net DESC` });
D('sales.attribute', { title: 'Sales by attribute', mod: 'm03',
  cols: 'Division:Division|Brand:Brand|Qty:Qty:num|Amount:Net amount:cur|Cost:Cost:cur|Margin:Margin:cur|MarginPct:Margin %:pct|Share:Share:pct',
  sql: `SELECT i.Division, i.Brand, SUM(l.Qty) Qty, SUM(l.Amount) Amount, SUM(l.Qty*l.CostRate) Cost, SUM(l.Amount/(1+l.GstRate) - l.Qty*l.CostRate) Margin,
          SUM(l.Amount/(1+l.GstRate) - l.Qty*l.CostRate)/NULLIF(SUM(l.Amount/(1+l.GstRate)),0) MarginPct, SUM(l.Amount)/NULLIF(SUM(SUM(l.Amount)) OVER(),0) Share
        FROM dash.vw_SalesLine l JOIN dash.vw_SalesHeader h ON h.SalesId=l.SalesId JOIN dash.vw_Item i ON i.ItemId=l.ItemId
        WHERE h.Status='Completed' AND h.InvoiceDate BETWEEN @from AND @to AND $BR(h.BranchId) GROUP BY i.Division, i.Brand ORDER BY Amount DESC` });
D('sales.mrp', { title: 'MRP-wise sales', mod: 'm03',
  cols: 'Band:MRP band|Styles:Styles:num|Qty:Qty:num|Amount:Net amount:cur|Realisation:Price realisation:pct|Share:Share:pct',
  sql: `;WITH x AS (SELECT CASE WHEN i.Mrp<500 THEN '1. < 500' WHEN i.Mrp<1000 THEN '2. 500–999' WHEN i.Mrp<2000 THEN '3. 1,000–1,999' WHEN i.Mrp<4000 THEN '4. 2,000–3,999' ELSE '5. 4,000+' END Band,
          l.ItemId, l.Qty, l.Amount, l.Qty*i.Mrp AS MrpVal FROM dash.vw_SalesLine l JOIN dash.vw_SalesHeader h ON h.SalesId=l.SalesId JOIN dash.vw_Item i ON i.ItemId=l.ItemId
          WHERE h.Status='Completed' AND h.InvoiceDate BETWEEN @from AND @to AND $BR(h.BranchId))
        SELECT Band, COUNT(DISTINCT ItemId) Styles, SUM(Qty) Qty, SUM(Amount) Amount, SUM(Amount)/NULLIF(SUM(MrpVal),0) Realisation, SUM(Amount)/NULLIF(SUM(SUM(Amount)) OVER(),0) Share FROM x GROUP BY Band ORDER BY Band` });
D('sales.hourly', { title: 'Sales by hour', mod: 'm04', cols: 'Hr:Hour|Bills:Bills:num|Net:Net:cur',
  sql: `SELECT CONCAT(FORMAT(DATEPART(HOUR,InvoiceAt),'00'),':00') Hr, COUNT(*) Bills, SUM(NetAmount) Net FROM dash.vw_SalesHeader WHERE Status='Completed' AND InvoiceDate BETWEEN @from AND @to AND $BR(BranchId) GROUP BY DATEPART(HOUR,InvoiceAt) ORDER BY DATEPART(HOUR,InvoiceAt)` });
D('sales.payment', { title: 'Payment mix', mod: 'm03', cols: 'PaymentMode:Payment|Bills:Bills:num|Net:Net:cur',
  sql: `SELECT PaymentMode, COUNT(*) Bills, SUM(NetAmount) Net FROM dash.vw_SalesHeader WHERE Status='Completed' AND InvoiceDate BETWEEN @from AND @to AND $BR(BranchId) GROUP BY PaymentMode ORDER BY Net DESC` });

/* ---------- store operations (m04) + classic Company View ---------- */
D('ops.shifts', { title: 'Shift close', mod: 'm04',
  cols: 'BizDate:Date:date|Branch:Branch|CounterCode:Counter:code|CashierName:Cashier|Bills:Bills:num|Sales:Sales:cur0|ExpectedCash:Expected cash:cur0|DeclaredCash:Declared:cur0|Variance:Variance:cur0|UpiReconciled:UPI recon:bool|CardBatchSettled:Card batch:bool|CloseStatus:Status:st',
  sql: `SELECT cs.BizDate, b.Name Branch, cs.CounterCode, cs.CashierName, cs.Bills, cs.Sales, cs.ExpectedCash, cs.DeclaredCash, cs.DeclaredCash-cs.ExpectedCash Variance, cs.UpiReconciled, cs.CardBatchSettled,
          CASE WHEN cs.DeclaredCash IS NULL THEN 'Open' WHEN ABS(cs.DeclaredCash-cs.ExpectedCash)>500 THEN 'Variance' ELSE 'Closed' END CloseStatus
        FROM core.CounterShift cs JOIN dash.vw_Branch b ON b.BranchId=cs.BranchId WHERE cs.BizDate BETWEEN DATEADD(DAY,-6,@to) AND @to AND $BR(cs.BranchId) ORDER BY cs.BizDate DESC, b.Name, cs.CounterCode` });
D('ops.exceptions', { title: 'Transaction exceptions', mod: 'm04',
  cols: 'EventAt:Time:dt|Branch:Branch|CounterCode:Counter:code|UserName:User|ExceptionType:Type:st|InvoiceNo:Invoice:code|Amount:Amount:cur0|Reason:Reason|ApprovedBy:Approved by',
  sql: `SELECT e.EventAt, b.Name Branch, e.CounterCode, e.UserName, e.ExceptionType, e.InvoiceNo, e.Amount, e.Reason, ISNULL(e.ApprovedBy,'— not approved') ApprovedBy
        FROM core.PosException e JOIN dash.vw_Branch b ON b.BranchId=e.BranchId WHERE $BR(e.BranchId) ORDER BY e.EventAt DESC` });
D('ops.checklist', { title: 'Store checklist (today)', mod: 'm04', cols: 'Branch:Branch|TaskName:Task|SlaTime:SLA|Status:Status:st|DoneAt:Done at:dt',
  sql: `SELECT b.Name Branch, c.TaskName, c.SlaTime, c.Status, c.DoneAt FROM core.StoreChecklist c JOIN dash.vw_Branch b ON b.BranchId=c.BranchId WHERE c.BizDate=@today AND $BR(c.BranchId) ORDER BY b.Name, c.SlaTime` });
D('ops.company', { title: 'Company view — daily operations', mod: 'm01',
  cols: 'Particular:Particulars|TCount:Count:num|TValue:Value:cur|YCount:Yesterday count:num|YValue:Yesterday value:cur',
  sql: `SELECT o.Particular, SUM(CASE WHEN o.BizDate=@to THEN o.TCount END) TCount, SUM(CASE WHEN o.BizDate=@to THEN o.TValue END) TValue,
          SUM(CASE WHEN o.BizDate=DATEADD(DAY,-1,@to) THEN o.TCount END) YCount, SUM(CASE WHEN o.BizDate=DATEADD(DAY,-1,@to) THEN o.TValue END) YValue
        FROM core.OpsDaily o WHERE o.BizDate BETWEEN DATEADD(DAY,-1,@to) AND @to AND $BR(o.BranchId) GROUP BY o.Particular, o.SortOrder ORDER BY o.SortOrder` });
D('ops.companybranch', { title: 'Company view — by branch', mod: 'm01',
  sql: `SELECT b.Name AS Branch, o.Particular, o.TValue FROM core.OpsDaily o JOIN dash.vw_Branch b ON b.BranchId=o.BranchId WHERE o.BizDate=@to AND $BR(o.BranchId)`,
  cols: 'Branch:Branch|Particular:Particular|TValue:Value:cur' });

/* ---------- pricing (m06) ---------- */
D('promo.list', { title: 'Promotions', mod: 'm06',
  cols: 'Name:Promotion|PromoType:Type|Division:Division|DiscountPct:Disc %:num|StartDate:Start:date|EndDate:End:date|Status:Status:st|BaselineSales:Baseline:cur|ActualSales:Actual:cur|Uplift:Uplift:pct|PromoCost:Cost:cur|Roi:Incr. ROI:pct|Redemptions:Redemptions:num',
  sql: `SELECT p.Name, p.PromoType, d.Name Division, p.DiscountPct, p.StartDate, p.EndDate, p.Status, p.BaselineSales, p.ActualSales,
          (p.ActualSales-p.BaselineSales)/NULLIF(p.BaselineSales,0) Uplift, p.PromoCost, ((p.ActualSales-p.BaselineSales)*p.MarginPct-p.PromoCost)/NULLIF(p.PromoCost,0) Roi, p.Redemptions
        FROM core.Promotion p LEFT JOIN core.Division d ON d.DivisionId=p.DivisionId ORDER BY p.StartDate DESC` });
D('pricing.margin', { title: 'Margin audit (below 25% realised margin)', mod: 'm06',
  cols: 'ItemCode:Item code:code|ItemName:Item|Division:Division|Mrp:MRP:cur0|AvgRate:Avg selling:cur0|CostRate:Cost:cur0|Margin:Realised margin:pct|Qty:Qty sold:num',
  sql: `SELECT i.ItemCode, i.ItemName, i.Division, i.Mrp, SUM(l.Amount)/NULLIF(SUM(l.Qty),0) AvgRate, i.CostRate,
          1 - SUM(l.Qty*l.CostRate)/NULLIF(SUM(l.Amount/(1+l.GstRate)),0) Margin, SUM(l.Qty) Qty
        FROM dash.vw_SalesLine l JOIN dash.vw_SalesHeader h ON h.SalesId=l.SalesId JOIN dash.vw_Item i ON i.ItemId=l.ItemId
        WHERE h.Status='Completed' AND h.InvoiceDate BETWEEN @from AND @to AND $BR(h.BranchId)
        GROUP BY i.ItemCode, i.ItemName, i.Division, i.Mrp, i.CostRate HAVING 1 - SUM(l.Qty*l.CostRate)/NULLIF(SUM(l.Amount/(1+l.GstRate)),0) < 0.25 ORDER BY Margin` });
D('pricing.discounts', { title: 'Discount analysis by branch', mod: 'm06', cols: 'Branch:Branch|Bills:Bills:num|Discounted:Bills with discount:num|Discount:Discount:cur|Rate:Discount rate:pct2',
  sql: `SELECT b.Name Branch, COUNT(*) Bills, SUM(CASE WHEN h.DiscountAmount>0 THEN 1 ELSE 0 END) Discounted, SUM(h.DiscountAmount) Discount, SUM(h.DiscountAmount)/NULLIF(SUM(h.GrossAmount),0) Rate
        FROM dash.vw_SalesHeader h JOIN dash.vw_Branch b ON b.BranchId=h.BranchId WHERE h.Status='Completed' AND h.InvoiceDate BETWEEN @from AND @to AND $BR(h.BranchId) GROUP BY b.Name ORDER BY Rate DESC` });

/* ---------- customers (m07) — classic Customer View ---------- */
D('cust.list', { title: 'Customers', mod: 'm07',
  cols: 'CustomerCode:Code:code|Name:Customer|CustomerType:Type|Location:Location|Mobile:Mobile::pii|Email:E-mail::pii|Gstin:GSTIN:code|CreditLimit:Credit limit:cur0|Balance:Balance:cur0|LoyaltyPoints:Points:num|Segment:Segment|LastPurchaseDate:Last purchase:date|Visits12m:Visits 12m:num|Value12m:Value 12m:cur0|ChurnScore:Churn risk:pct',
  sql: `SELECT TOP 3000 c.CustomerId, c.CustomerCode, c.Name, c.CustomerType, c.Location, c.Mobile, c.Email, c.Gstin, c.CreditLimit, ISNULL(pb.Balance,0) Balance, c.LoyaltyPoints, c.Segment,
          c.LastPurchaseDate, c.Visits12m, c.Value12m, c.ChurnScore
        FROM dash.vw_Customer c LEFT JOIN dash.vw_PartyBalance pb ON pb.PartyType='C' AND pb.PartyId=c.CustomerId
        WHERE (@f1 IS NULL OR c.CustomerType=@f1) AND (@all=1 OR c.CustomerType<>'Member' OR $BR(c.HomeBranchId)) ORDER BY ISNULL(pb.Balance,0) DESC, c.Value12m DESC` });
D('cust.txn', { title: 'Customer transactions', mod: 'm07',
  cols: 'TxnDate:Date:date|Customer:Customer|DocType:Type|DocNo:Doc no:code|Gross:Gross:cur0|Discount:Discount:cur0|Gst:GST:cur0|Debit:Debit:cur0|Credit:Credit:cur0',
  sql: `SELECT TOP 3000 t.TxnDate, c.Name Customer, t.DocType, t.DocNo, t.Gross, t.Discount, t.Gst, t.Debit, t.Credit FROM dash.vw_PartyTxn t JOIN dash.vw_Customer c ON c.CustomerId=t.PartyId
        WHERE t.PartyType='C' AND (@id IS NULL OR CAST(t.PartyId AS NVARCHAR(20))=@id) AND t.TxnDate BETWEEN DATEADD(DAY,-365,@to) AND @to ORDER BY t.TxnDate DESC` });
D('cust.accounts', { title: 'Customer accounts', mod: 'm07',
  cols: 'Name:Customer|CustomerType:Type|Bills:Bills:num|Receipts:Receipts:num|Returns:Returns:num|Balance:Balance:cur0|CreditLimit:Limit:cur0|OverLimit:Over limit:bool|LastTxnDate:Last txn:date|Idle:Idle days:num',
  sql: `SELECT c.Name, c.CustomerType, b.Bills, b.Receipts, b.Returns, b.Balance, c.CreditLimit, CAST(CASE WHEN c.CustomerType<>'Member' AND b.Balance>c.CreditLimit THEN 1 ELSE 0 END AS BIT) OverLimit,
          b.LastTxnDate, DATEDIFF(DAY,b.LastTxnDate,@today) Idle FROM dash.vw_PartyBalance b JOIN dash.vw_Customer c ON c.CustomerId=b.PartyId WHERE b.PartyType='C' ORDER BY b.Balance DESC` });
D('cust.ageing', { title: 'Receivable ageing', mod: 'm12', cols: 'Name:Customer|CustomerType:Type|Balance:Balance:cur0|CreditLimit:Limit:cur0|LastTxnDate:Last txn:date|IdleDays:Idle days:num|Bucket:Age bucket:st',
  sql: `EXEC dash.usp_ReceivableAgeing @AsOf=@today` });
D('cust.segments', { title: 'RFM segments', mod: 'm07', cols: 'Segment:Segment|Members:Members:num|Value:Value 12m:cur|AvgVisits:Avg visits:dec|ChurnRisk:Churn ≥0.75:num|Contactable:Contactable:num',
  sql: `SELECT ISNULL(Segment,'Unscored') Segment, COUNT(*) Members, SUM(Value12m) Value, AVG(Visits12m*1.0) AvgVisits, SUM(CASE WHEN ChurnScore>=0.75 THEN 1 ELSE 0 END) ChurnRisk,
          SUM(CASE WHEN SmsConsent=1 OR WhatsAppConsent=1 OR EmailConsent=1 THEN 1 ELSE 0 END) Contactable FROM dash.vw_Customer WHERE CustomerType='Member' AND (@all=1 OR $BR(HomeBranchId)) GROUP BY Segment ORDER BY Value DESC` });
D('cust.churn', { title: 'Churn worklist', mod: 'm07',
  cols: 'CustomerCode:Code:code|Name:Member|Mobile:Mobile::pii|Segment:Segment|LastPurchaseDate:Last purchase:date|Visits12m:Visits:num|Value12m:Value 12m:cur0|ChurnScore:Churn prob.:pct|Reason:Reason code|Channel:Reachable via|Nba:Next best action',
  sql: `SELECT TOP 500 CustomerCode, Name, Mobile, Segment, LastPurchaseDate, Visits12m, Value12m, ChurnScore,
          CASE WHEN DATEDIFF(DAY,LastPurchaseDate,@today)>120 THEN 'Lapsed > 120 d' WHEN Visits12m<=1 THEN 'Single visit' ELSE 'Frequency drop' END Reason,
          CASE WHEN WhatsAppConsent=1 THEN 'WhatsApp' WHEN SmsConsent=1 THEN 'SMS' WHEN EmailConsent=1 THEN 'E-mail' ELSE '— no consent' END Channel,
          CASE WHEN Value12m>15000 THEN 'Personal call + 15% voucher' WHEN Value12m>5000 THEN 'WhatsApp 10% voucher' ELSE 'SMS festive reminder' END Nba
        FROM dash.vw_Customer WHERE CustomerType='Member' AND ChurnScore>=0.75 AND (@all=1 OR $BR(HomeBranchId)) ORDER BY Value12m DESC` });
D('cust.cohort', { title: 'Cohort retention', mod: 'm07', cols: 'CohortMonth:Cohort:date|CohortSize:Size:num|MonthNo:Month #:num|RetainedPct:Retained %:num',
  sql: `SELECT CohortMonth, CohortSize, MonthNo, RetainedPct FROM core.CohortRetention ORDER BY CohortMonth, MonthNo` });
D('loyalty.ledger', { title: 'Loyalty ledger', mod: 'm07', cols: 'EntryDate:Date:date|Customer:Member|EntryType:Type:st|Points:Points:num|RefNo:Reference:code',
  sql: `SELECT TOP 2000 l.EntryDate, c.Name Customer, l.EntryType, l.Points, l.RefNo FROM core.LoyaltyLedger l JOIN dash.vw_Customer c ON c.CustomerId=l.CustomerId ORDER BY l.EntryDate DESC` });
D('loyalty.summary', { title: 'Loyalty points by type', mod: 'm07', cols: 'EntryType:Type|Entries:Entries:num|Points:Points:num|Value:Value @₹0.25:cur',
  sql: `SELECT EntryType, COUNT(*) Entries, SUM(Points) Points, SUM(Points)*0.25 Value FROM core.LoyaltyLedger WHERE EntryDate >= DATEADD(MONTH,-12,@today) GROUP BY EntryType` });

/* ---------- marketing (m08) + Message Centre + Address Book ---------- */
D('mkt.campaigns', { title: 'Campaigns', mod: 'm08',
  cols: 'Name:Campaign|Channel:Channel|Audience:Audience|StartDate:Start:date|Status:Status:st|Spend:Spend:cur|Reach:Reach:num|Clicks:Clicks:num|Conversions:Conversions:num|Revenue:Revenue:cur|Roas:ROAS:dec|NewCustomers:New customers:num|Cac:CAC:cur0',
  sql: `SELECT Name, Channel, Audience, StartDate, Status, Spend, Reach, Clicks, Conversions, Revenue, Revenue/NULLIF(Spend,0) Roas, NewCustomers, Spend/NULLIF(NewCustomers,0) Cac FROM core.Campaign WHERE IsRetailMedia=0 ORDER BY StartDate DESC` });
D('mkt.attribution', { title: 'Attribution (last-touch vs linear)', mod: 'm08', cols: 'Channel:Channel|Spend:Spend:cur|LastTouch:Last-touch revenue:cur|Linear:Linear revenue:cur|RoasLT:ROAS (LT):dec',
  sql: `SELECT Channel, SUM(Spend) Spend, SUM(Revenue) LastTouch, SUM(Revenue)*0.82 + SUM(SUM(Revenue)) OVER()*0.18/COUNT(*) OVER() Linear, SUM(Revenue)/NULLIF(SUM(Spend),0) RoasLT
        FROM core.Campaign WHERE IsRetailMedia=0 GROUP BY Channel` });
D('mkt.retailmedia', { title: 'Retail media', mod: 'm08', cols: 'Name:Placement|Channel:Surface|StartDate:Start:date|Status:Status:st|Revenue:Advertiser fee:cur|Reach:Impressions:num',
  sql: `SELECT Name, Channel, StartDate, Status, Revenue, Reach FROM core.Campaign WHERE IsRetailMedia=1` });
D('mkt.consent', { title: 'Consent audit', mod: 'm08', cols: 'EventAt:Time:dt|Customer:Customer|Mobile:Mobile::pii|Channel:Channel|EventType:Event:st|Source:Source',
  sql: `SELECT TOP 2000 e.EventAt, c.Name Customer, c.Mobile, e.Channel, e.EventType, e.Source FROM core.ConsentEvent e JOIN dash.vw_Customer c ON c.CustomerId=e.CustomerId ORDER BY e.EventAt DESC` });
D('mkt.audience', { title: 'Segment builder — audience', mod: 'm08',
  cols: 'Name:Member|Mobile:Mobile::pii|Location:Location|Segment:Segment|LastPurchaseDate:Last purchase:date|Visits12m:Visits:num|Value12m:Value 12m:cur0|ChurnScore:Churn:pct',
  params: (_req, q) => ({ minValue: q.minValue != null ? +q.minValue : 0, maxRecency: q.maxRecency != null ? +q.maxRecency : 3650, minVisits: q.minVisits != null ? +q.minVisits : 0, channel: q.channel || 'Any', segment: q.segment || null }),
  sql: `SELECT TOP 5000 Name, Mobile, Location, Segment, LastPurchaseDate, Visits12m, Value12m, ChurnScore FROM dash.vw_Customer
        WHERE CustomerType='Member' AND ISNULL(Value12m,0)>=@minValue AND DATEDIFF(DAY,ISNULL(LastPurchaseDate,'2000-01-01'),@today)<=@maxRecency AND ISNULL(Visits12m,0)>=@minVisits
          AND (@segment IS NULL OR Segment=@segment)
          AND (@channel='Any' OR (@channel='SMS' AND SmsConsent=1) OR (@channel='WhatsApp' AND WhatsAppConsent=1) OR (@channel='E-mail' AND EmailConsent=1))
          AND (SmsConsent=1 OR WhatsAppConsent=1 OR EmailConsent=1) ORDER BY Value12m DESC` });
D('msg.gateways', { title: 'SMS configuration', mod: 'm08',
  cols: 'Name:Gateway|CompanyName:Company|Url:URL|UserAttr:User attr|UserValue:User value|PasswordAttr:Password attr|PasswordValue:Password value|SenderAttr:Sender attr|SenderValue:Sender ID|MobileAttr:Mobile attr|MessageAttr:Message attr|CountryCodeAttr:Country attr|CountryCodeValue:Country code|ApiAttr:API attr|ApiValue:API value|PrefixCountryCode:Prefix CC:bool|DefaultNumbers:Default numbers|Balance:Balance:num|IsActive:Active:bool',
  sql: `SELECT GatewayId, Name, CompanyName, Url, UserAttr, UserValue, PasswordAttr, '••••••' PasswordValue, SenderAttr, SenderValue, MobileAttr, MessageAttr, CountryCodeAttr, CountryCodeValue, ApiAttr,
          CASE WHEN ApiValue IS NULL THEN NULL ELSE CONCAT(LEFT(ApiValue,4),'••••') END ApiValue, PrefixCountryCode, DefaultNumbers, Balance, IsActive FROM core.SmsGateway` });
D('msg.mailcfg', { title: 'Mail configuration', mod: 'm08', cols: 'FromAddress:From|Host:SMTP host|Port:Port:num|UserName:User|IsDefault:Default:bool',
  sql: `SELECT MailConfigId, FromAddress, Host, Port, UserName, IsDefault FROM core.MailConfig` });
D('msg.templates', { title: 'Message templates', mod: 'm08', cols: 'Name:Template|Channel:Channel|ScreenName:Screen|Body:Body|FieldMapJson:Field map:code',
  sql: `SELECT TemplateId, Name, Channel, ScreenName, Body, FieldMapJson FROM core.MessageTemplate WHERE (@f1 IS NULL OR Channel=@f1) ORDER BY Channel, Name` });
D('msg.smslog', { title: 'SMS report', mod: 'm08',
  cols: 'SentAt:Sent:dt|Mobile:Mobile::pii|RecipientName:Recipient|GatewayName:Gateway|TemplateName:Template|Body:Message|Status:Status:st|ProviderRef:Provider ref:code|Responded:Responded:bool|SentBy:Sent by',
  sql: `SELECT TOP 3000 SentAt, Mobile, RecipientName, GatewayName, TemplateName, Body, Status, ProviderRef, Responded, SentBy FROM core.SmsLog
        WHERE CAST(SentAt AS DATE) BETWEEN DATEADD(DAY,-30,@to) AND @to ORDER BY SentAt DESC` });
D('addr.list', { title: 'Address book', mod: 'm08',
  cols: 'AddressType:Type|SourceType:Source|Title:Title|FirstName:First name|LastName:Last name|Company:Company|JobTitle:Job title|Email:E-mail::pii|OfficePhone:Office phone::pii|Mobile:Mobile::pii|City:City|State:State|Country:Country|DateOfBirth:Birthday:date',
  sql: `SELECT TOP 5000 AddressId, AddressType, SourceType, Title, FirstName, LastName, Company, JobTitle, Email, OfficePhone, Mobile, City, State, Country, DateOfBirth
        FROM core.AddressBook WHERE (@f1 IS NULL OR AddressType=@f1) ORDER BY FirstName` });

module.exports = {};
