'use strict';
/* SQL datasets — inventory, procurement, warehouse (+ classic Stock / Supplier / Purchase views). */
const { D } = require('./index');

/* ---------- inventory (m09) ---------- */
D('stock.closing', { title: 'Closing stock', mod: 'm09',
  cols: 'Branch:Branch|ItemCode:Item code:code|ItemName:Item|Brand:Brand|Division:Division|OnHandQty:Qty:num|ReservedQty:Reserved:num|CostRate:Cost:cur0|Mrp:MRP:cur0|CostValue:Value @cost:cur|MrpValue:Value @MRP:cur|LastSaleDate:Last sale:date',
  sql: `SELECT TOP 5000 b.Name Branch, i.ItemCode, i.ItemName, i.Brand, i.Division, sp.OnHandQty, sp.ReservedQty, i.CostRate, i.Mrp, sp.OnHandQty*i.CostRate CostValue, sp.OnHandQty*i.Mrp MrpValue, sp.LastSaleDate
        FROM dash.vw_StockPosition sp JOIN dash.vw_Item i ON i.ItemId=sp.ItemId JOIN dash.vw_Branch b ON b.BranchId=sp.BranchId
        WHERE sp.OnHandQty<>0 AND $BR(sp.BranchId) AND (@f1 IS NULL OR i.Division=@f1) ORDER BY CostValue DESC` });
D('stock.bybranch', { title: 'Stock by location', mod: 'm02',
  cols: 'Branch:Branch|Skus:SKUs:num|Qty:Qty:num|CostValue:Value @cost:cur|MrpValue:Value @MRP:cur|Sold30:Sold 30d:num|Cover:Days cover:num|Stockouts:Stock-out SKUs:num',
  sql: `SELECT b.Name Branch, COUNT(*) Skus, SUM(sp.OnHandQty) Qty, SUM(sp.OnHandQty*i.CostRate) CostValue, SUM(sp.OnHandQty*i.Mrp) MrpValue, SUM(sp.Sold30Qty) Sold30,
          SUM(sp.OnHandQty)/NULLIF(SUM(sp.Sold30Qty)/30.0,0) Cover, SUM(CASE WHEN sp.OnHandQty<=2 AND sp.Sold30Qty>0 THEN 1 ELSE 0 END) Stockouts
        FROM dash.vw_StockPosition sp JOIN dash.vw_Item i ON i.ItemId=sp.ItemId JOIN dash.vw_Branch b ON b.BranchId=sp.BranchId WHERE $BR(sp.BranchId) GROUP BY b.Name ORDER BY CostValue DESC` });
D('stock.ledger', { title: 'Stock ledger', mod: 'm09',
  cols: 'EntryDate:Date:date|Branch:Branch|ItemCode:Item code:code|ItemName:Item|DocType:Doc type|DocNo:Doc no:code|Party:Party|InQty:In:num|OutQty:Out:num|Balance:Running balance:num',
  sql: `SELECT TOP 3000 l.EntryDate, b.Name Branch, i.ItemCode, i.ItemName, l.DocType, l.DocNo, l.Party, l.InQty, l.OutQty,
          SUM(l.InQty-l.OutQty) OVER(PARTITION BY l.BranchId, l.ItemId ORDER BY l.EntryDate, l.EntryId ROWS UNBOUNDED PRECEDING) Balance
        FROM dash.vw_StockLedger l JOIN dash.vw_Item i ON i.ItemId=l.ItemId JOIN dash.vw_Branch b ON b.BranchId=l.BranchId
        WHERE $BR(l.BranchId) AND (@id IS NULL OR i.ItemCode=@id OR CAST(i.ItemId AS NVARCHAR(20))=@id) ORDER BY l.EntryDate DESC, l.EntryId DESC` });
D('stock.counts', { title: 'Stock counts', mod: 'm09',
  cols: 'CountDate:Date:date|Branch:Branch|CountType:Type|Status:Status:st|Lines:SKUs counted:num|Matched:Matched:num|Accuracy:Accuracy:pct|VarianceQty:Variance qty:num|VarianceValue:Variance value:cur',
  sql: `SELECT c.CountDate, b.Name Branch, c.CountType, c.Status, COUNT(*) Lines, SUM(CASE WHEN l.SystemQty=l.CountedQty THEN 1 ELSE 0 END) Matched,
          SUM(CASE WHEN l.SystemQty=l.CountedQty THEN 1 ELSE 0 END)*1.0/NULLIF(COUNT(*),0) Accuracy, SUM(l.CountedQty-l.SystemQty) VarianceQty, SUM((l.CountedQty-l.SystemQty)*i.CostRate) VarianceValue
        FROM core.StockCount c JOIN core.StockCountLine l ON l.CountId=c.CountId JOIN dash.vw_Branch b ON b.BranchId=c.BranchId JOIN dash.vw_Item i ON i.ItemId=l.ItemId
        WHERE $BR(c.BranchId) GROUP BY c.CountId, c.CountDate, b.Name, c.CountType, c.Status ORDER BY c.CountDate DESC` });
D('stock.transferreq', { title: 'Transfer requests', mod: 'm09', cols: 'TransferNo:Transfer:code|FromB:From|ToB:To|ItemName:Item|Qty:Qty:num|Status:Status:st|ApprovalNo:Approval:code|CreatedAt:Created:dt',
  sql: `SELECT TOP 500 t.TransferNo, f.Name FromB, d.Name ToB, i.ItemName, t.Qty, t.Status, t.ApprovalNo, t.CreatedAt FROM core.StockTransferRequest t
        JOIN dash.vw_Branch f ON f.BranchId=t.FromBranchId JOIN dash.vw_Branch d ON d.BranchId=t.ToBranchId JOIN dash.vw_Item i ON i.ItemId=t.ItemId
        WHERE $BR(t.FromBranchId) OR $BR(t.ToBranchId) ORDER BY t.CreatedAt DESC` });
D('stock.size', { title: 'Core size availability', mod: 'm05', cols: 'Division:Division|SizeCode:Size|AvailablePct:Available %:num',
  sql: `SELECT d.Name Division, s.SizeCode, s.AvailablePct FROM core.SizeAvailability s JOIN core.Division d ON d.DivisionId=s.DivisionId
        ORDER BY d.Name, CASE s.SizeCode WHEN 'S' THEN 1 WHEN 'M' THEN 2 WHEN 'L' THEN 3 WHEN 'XL' THEN 4 WHEN 'XXL' THEN 5 ELSE 6 END` });
D('stock.adjustments', { title: 'Stock adjustments', mod: 'm09', cols: 'CreatedAt:Date:dt|Branch:Branch|ItemName:Item|Qty:Qty:num|Value:Value:cur|Reason:Reason|Status:Status:st|ApprovalNo:Approval:code',
  sql: `SELECT a.CreatedAt, b.Name Branch, i.ItemName, a.Qty, a.Value, a.Reason, a.Status, a.ApprovalNo FROM core.StockAdjustment a JOIN dash.vw_Branch b ON b.BranchId=a.BranchId
        LEFT JOIN dash.vw_Item i ON i.ItemId=a.ItemId WHERE $BR(a.BranchId) ORDER BY a.CreatedAt DESC` });

/* ---------- procurement (m10) ---------- */
D('proc.pr', { title: 'Purchase requisitions', mod: 'm10', cols: 'PrNo:PR no:code|PrDate:Date:date|Branch:Branch|Division:Division|Lines:Lines:num|Value:Value:cur|RequestedBy:Requested by|Status:Status:st',
  sql: `SELECT p.PrNo, p.PrDate, ISNULL(b.Name,'Central') Branch, ISNULL(d.Name,'Mixed') Division, p.Lines, p.Value, p.RequestedBy, p.Status
        FROM core.PurchaseRequisition p LEFT JOIN dash.vw_Branch b ON b.BranchId=p.BranchId LEFT JOIN core.Division d ON d.DivisionId=p.DivisionId ORDER BY p.PrDate DESC` });
D('proc.po', { title: 'Purchase orders', mod: 'm10',
  cols: 'PoNo:PO no:code|PoDate:Date:date|SupplierName:Supplier|Branch:Deliver to|DueDate:Due:date|Lines:Lines:num|OrderedQty:Ordered:num|ReceivedQty:Received:num|PoValue:PO value:cur|OpenValue:Open value:cur|Status:Status:st',
  sql: `SELECT po.PoId, po.PoNo, po.PoDate, po.SupplierName, ISNULL(b.Name,'Central WH') Branch, po.DueDate, po.Lines, po.OrderedQty, po.ReceivedQty, po.PoValue, po.OpenValue, po.Status
        FROM dash.vw_PurchaseOrder po LEFT JOIN dash.vw_Branch b ON b.BranchId=po.BranchId WHERE (@f1 IS NULL OR po.Status=@f1) ORDER BY CASE po.Status WHEN 'Overdue' THEN 0 WHEN 'Open' THEN 1 WHEN 'Partially received' THEN 2 ELSE 3 END, po.DueDate` });
D('proc.polines', { title: 'PO lines', mod: 'm10', cols: 'LineNo:#:num|ItemCode:Item code:code|ItemName:Item|OrderedQty:Ordered:num|ReceivedQty:Received:num|Rate:Rate:cur0|Open:Open value:cur0',
  sql: `SELECT l.LineNo, i.ItemCode, i.ItemName, l.OrderedQty, l.ReceivedQty, l.Rate, (l.OrderedQty-l.ReceivedQty)*l.Rate [Open] FROM core.PurchaseOrderLine l JOIN core.PurchaseOrder p ON p.PoId=l.PoId
        JOIN dash.vw_Item i ON i.ItemId=l.ItemId WHERE p.PoNo=@id OR CAST(p.PoId AS NVARCHAR(20))=@id ORDER BY l.LineNo` });
D('proc.grn', { title: 'GRN & invoice match', mod: 'm10', cols: 'GrnNo:GRN:code|GrnDate:Date:date|Supplier:Supplier|PoNo:PO:code|Value:Value:cur|MatchStatus:3-way match:st|IsPosted:Posted:bool',
  sql: `SELECT g.GrnNo, g.GrnDate, s.Name Supplier, p.PoNo, g.Value, g.MatchStatus, g.IsPosted FROM core.Grn g JOIN dash.vw_Supplier s ON s.SupplierId=g.SupplierId LEFT JOIN core.PurchaseOrder p ON p.PoId=g.PoId
        ORDER BY g.IsPosted, g.GrnDate DESC` });
D('proc.suppliers', { title: 'Supplier scorecard', mod: 'm10',
  cols: 'SupplierCode:Code:code|Name:Supplier|SupplierType:Type|City:City|LeadDays:Lead (d):num|Purchases:Purchases 6m:cur|Returns:Returns 6m:cur|ReturnPct:Return %:pct|Otif:OTIF:pct|Ppv:PPV:cur|Margin:Avg margin:pct|Balance:Payable:cur|Score:Score:num',
  sql: `SELECT s.SupplierId, s.SupplierCode, s.Name, s.SupplierType, s.City, s.LeadDays, p.Purchases, p.Returns, p.Returns/NULLIF(p.Purchases,0) ReturnPct, p.Otif, p.Ppv, p.Margin, -ISNULL(b.Balance,0) Balance,
          CAST(ROUND(ISNULL(p.Otif,0)*60 + (1-ISNULL(p.Returns/NULLIF(p.Purchases,0),0)*5)*25 + CASE WHEN s.LeadDays<=10 THEN 15 ELSE 5 END,0) AS INT) Score
        FROM dash.vw_Supplier s
        OUTER APPLY (SELECT SUM(PurchaseValue) Purchases, SUM(ReturnValue) Returns, SUM(CASE WHEN OnTime<InFull THEN OnTime ELSE InFull END)*1.0/NULLIF(SUM(DeliveriesDue),0) Otif, SUM(Ppv) Ppv, AVG(AvgMarginPct) Margin
                     FROM core.SupplierPerformance WHERE SupplierId=s.SupplierId AND MonthStart >= DATEADD(MONTH,-6,@today)) p
        LEFT JOIN dash.vw_PartyBalance b ON b.PartyType='S' AND b.PartyId=s.SupplierId ORDER BY p.Purchases DESC` });
D('proc.suppliertxn', { title: 'Supplier transactions', mod: 'm10',
  cols: 'TxnDate:Date:date|Supplier:Supplier|DocType:Type|DocNo:Doc no:code|DueDate:Due:date|Gross:Gross:cur0|Gst:GST:cur0|Debit:Debit:cur0|Credit:Credit:cur0',
  sql: `SELECT TOP 3000 t.TxnDate, s.Name Supplier, t.DocType, t.DocNo, t.DueDate, t.Gross, t.Gst, t.Debit, t.Credit FROM dash.vw_PartyTxn t JOIN dash.vw_Supplier s ON s.SupplierId=t.PartyId
        WHERE t.PartyType='S' AND (@id IS NULL OR CAST(t.PartyId AS NVARCHAR(20))=@id) AND t.TxnDate BETWEEN DATEADD(DAY,-365,@to) AND @to ORDER BY t.TxnDate DESC` });
D('proc.supplieracc', { title: 'Supplier accounts', mod: 'm10', cols: 'Name:Supplier|Bills:Bills:num|Receipts:Payments:num|Returns:Debit notes:num|Payable:Payable:cur0|Due7:Due in 7 days:cur0|LastTxnDate:Last txn:date',
  sql: `SELECT s.Name, b.Bills, b.Receipts, b.Returns, -b.Balance Payable,
          (SELECT SUM(Credit) FROM dash.vw_PartyTxn t WHERE t.PartyType='S' AND t.PartyId=s.SupplierId AND t.DocType='Purchase Invoice' AND t.DueDate BETWEEN @today AND DATEADD(DAY,7,@today)) Due7, b.LastTxnDate
        FROM dash.vw_PartyBalance b JOIN dash.vw_Supplier s ON s.SupplierId=b.PartyId WHERE b.PartyType='S' ORDER BY Payable DESC` });
D('proc.price', { title: 'Price history', mod: 'm10', cols: 'Supplier:Supplier|MonthStart:Month:date|AvgLandedCost:Avg landed cost:cur0|ReferenceCost:Reference:cur0|Variance:Variance:pct',
  sql: `SELECT s.Name Supplier, h.MonthStart, h.AvgLandedCost, h.ReferenceCost, h.AvgLandedCost/NULLIF(h.ReferenceCost,0)-1 Variance FROM core.PurchasePriceHistory h JOIN dash.vw_Supplier s ON s.SupplierId=h.SupplierId
        WHERE (@id IS NULL OR CAST(h.SupplierId AS NVARCHAR(20))=@id) ORDER BY s.Name, h.MonthStart` });
D('proc.otif', { title: 'Supplier OTIF trend', mod: 'm10', cols: 'MonthStart:Month:date|Otif:OTIF:pct|Purchases:Purchases:cur',
  sql: `SELECT MonthStart, SUM(CASE WHEN OnTime<InFull THEN OnTime ELSE InFull END)*1.0/NULLIF(SUM(DeliveriesDue),0) Otif, SUM(PurchaseValue) Purchases FROM core.SupplierPerformance GROUP BY MonthStart ORDER BY MonthStart` });
/* classic Purchase View — Summary / Attribute / MRP-wise */
D('purchase.summary', { title: 'Purchase summary', mod: 'm10', cols: 'Branch:Branch|Days:Days:num|Qty:Qty:num|Amount:Amount:cur|Discount:Discount:cur|Share:Share:pct',
  sql: `SELECT b.Name Branch, COUNT(*) Days, SUM(p.Qty) Qty, SUM(p.Amount) Amount, SUM(p.Discount) Discount, SUM(p.Amount)/NULLIF(SUM(SUM(p.Amount)) OVER(),0) Share
        FROM core.PurchaseDaily p JOIN dash.vw_Branch b ON b.BranchId=p.BranchId WHERE p.BizDate BETWEEN @from AND @to AND $BR(p.BranchId) GROUP BY b.Name ORDER BY Amount DESC` });
D('purchase.attribute', { title: 'Purchase by attribute', mod: 'm10', cols: 'Division:Division|Brand:Brand|Lines:PO lines:num|Qty:Ordered qty:num|Amount:Amount:cur|Received:Received %:pct',
  sql: `SELECT i.Division, i.Brand, COUNT(*) Lines, SUM(l.OrderedQty) Qty, SUM(l.OrderedQty*l.Rate) Amount, SUM(l.ReceivedQty)/NULLIF(SUM(l.OrderedQty),0) Received
        FROM core.PurchaseOrderLine l JOIN core.PurchaseOrder p ON p.PoId=l.PoId JOIN dash.vw_Item i ON i.ItemId=l.ItemId WHERE p.PoDate BETWEEN DATEADD(DAY,-180,@to) AND @to GROUP BY i.Division, i.Brand ORDER BY Amount DESC` });
D('purchase.mrp', { title: 'MRP-wise purchase', mod: 'm10', cols: 'Band:MRP band|Styles:Styles:num|Qty:Qty:num|Amount:Cost value:cur|MrpValue:MRP value:cur|Markup:Markup:pct',
  sql: `;WITH x AS (SELECT CASE WHEN i.Mrp<500 THEN '1. < 500' WHEN i.Mrp<1000 THEN '2. 500–999' WHEN i.Mrp<2000 THEN '3. 1,000–1,999' WHEN i.Mrp<4000 THEN '4. 2,000–3,999' ELSE '5. 4,000+' END Band,
          l.ItemId, l.OrderedQty Qty, l.OrderedQty*l.Rate Amount, l.OrderedQty*i.Mrp MrpValue FROM core.PurchaseOrderLine l JOIN core.PurchaseOrder p ON p.PoId=l.PoId JOIN dash.vw_Item i ON i.ItemId=l.ItemId
          WHERE p.PoDate BETWEEN DATEADD(DAY,-180,@to) AND @to)
        SELECT Band, COUNT(DISTINCT ItemId) Styles, SUM(Qty) Qty, SUM(Amount) Amount, SUM(MrpValue) MrpValue, SUM(MrpValue)/NULLIF(SUM(Amount),0)-1 Markup FROM x GROUP BY Band ORDER BY Band` });
D('purchase.daily', { title: 'Purchase trend', mod: 'm10', cols: 'BizDate:Date:date|Amount:Amount:cur',
  sql: `SELECT BizDate, SUM(Amount) Amount FROM core.PurchaseDaily WHERE BizDate BETWEEN DATEADD(DAY,-89,@to) AND @to AND $BR(BranchId) GROUP BY BizDate ORDER BY BizDate` });

/* ---------- warehouse (m11) ---------- */
D('wh.tasks', { title: 'WMS task board', mod: 'm11', cols: 'TaskNo:Task:code|TaskType:Type|Location:Location|Lines:Lines:num|CreatedAt:Created:dt|DueAt:Due:dt|AgeMin:Age (min):num|Breach:SLA breach:bool|Status:Status:st',
  sql: `SELECT TaskNo, TaskType, Location, Lines, CreatedAt, DueAt, DATEDIFF(MINUTE,CreatedAt,SYSDATETIME()) AgeMin, CAST(CASE WHEN DueAt<SYSDATETIME() THEN 1 ELSE 0 END AS BIT) Breach, Status
        FROM core.WmsTask WHERE Status='Open' ORDER BY DueAt` });
D('wh.tasksummary', { title: 'Tasks by type', mod: 'm11', cols: 'TaskType:Type|Open:Open:num|Breaching:Breaching SLA:num|Lines:Lines:num',
  sql: `SELECT TaskType, COUNT(*) [Open], SUM(CASE WHEN DueAt<SYSDATETIME() THEN 1 ELSE 0 END) Breaching, SUM(Lines) Lines FROM core.WmsTask WHERE Status='Open' GROUP BY TaskType` });
D('wh.shipments', { title: 'Dispatch register', mod: 'm11', cols: 'Awb:AWB:code|RefNo:Reference:code|Carrier:Carrier|ShipDate:Shipped:date|Boxes:Boxes:num|WeightKg:Kg:dec|Destination:Destination|Status:Status:st|Eta:ETA:date|CostAmount:Freight:cur0',
  sql: `SELECT TOP 2000 Awb, RefNo, Carrier, ShipDate, Boxes, WeightKg, Destination, Status, Eta, CostAmount FROM core.Shipment WHERE ShipDate >= DATEADD(DAY,-30,@to) ORDER BY ShipDate DESC` });
D('wh.carriers', { title: 'Carrier performance', mod: 'm11', cols: 'Carrier:Carrier|Shipments:Shipments:num|Exceptions:Exceptions:num|ExRate:Exception %:pct|Delivered:Delivered:num|Cost:Freight:cur',
  sql: `SELECT Carrier, COUNT(*) Shipments, SUM(CASE WHEN Status LIKE 'Exception%' THEN 1 ELSE 0 END) Exceptions, SUM(CASE WHEN Status LIKE 'Exception%' THEN 1.0 ELSE 0 END)/COUNT(*) ExRate,
          SUM(CASE WHEN Status='Delivered' THEN 1 ELSE 0 END) Delivered, SUM(CostAmount) Cost FROM core.Shipment WHERE ShipDate >= DATEADD(DAY,-30,@to) GROUP BY Carrier` });
D('wh.exceptions', { title: 'Delivery exception queue', mod: 'm11', cols: 'Awb:AWB:code|RefNo:Reference:code|Carrier:Carrier|ShipDate:Shipped:date|Destination:Destination|Status:Status:st|Eta:ETA:date',
  sql: `SELECT Awb, RefNo, Carrier, ShipDate, Destination, Status, Eta FROM core.Shipment WHERE Status LIKE 'Exception%' ORDER BY ShipDate` });
D('wh.zones', { title: 'Capacity by zone', mod: 'm11', cols: 'ZoneName:Zone|Bins:Bins:num|UsedBins:Used:num|Util:Utilisation:pct|Free:Free bins:num',
  sql: `SELECT ZoneName, Bins, UsedBins, UsedBins*1.0/NULLIF(Bins,0) Util, Bins-UsedBins Free FROM core.WarehouseZone ORDER BY Util DESC` });

module.exports = {};
