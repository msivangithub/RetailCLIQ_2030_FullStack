/* =====================================================================
   TENANT database — demo data generator (deterministic, relative to today).
   EXEC dash.usp_SeedDemoData;            -- wipes core.* demo data and regenerates
   Do NOT run on a production tenant that maps to live RetailCLIQ tables.
   Volumes: 2 years daily sales x 6 branches, ~25k invoices / ~55k lines (last 31 days),
   ~100 SKUs, ~430 customers, 49 suppliers, ~60 employees.
   ===================================================================== */
SET NOCOUNT ON;
GO
CREATE OR ALTER FUNCTION dash.fn_R(@s NVARCHAR(200)) RETURNS FLOAT WITH SCHEMABINDING
AS BEGIN RETURN (ABS(CAST(CHECKSUM(HASHBYTES('SHA2_256', @s)) AS BIGINT)) % 1000000) / 1000000.0; END
GO
CREATE OR ALTER PROCEDURE dash.usp_SeedDemoData
AS
BEGIN
SET NOCOUNT ON; SET XACT_ABORT ON;
DECLARE @Today DATE = CAST(SYSDATETIME() AS DATE);
DECLARE @NowMin INT = DATEDIFF(MINUTE, CAST(@Today AS DATETIME2), SYSDATETIME());
DECLARE @TodayFrac FLOAT = CASE WHEN @NowMin < 600 THEN 0.05 WHEN @NowMin > 1260 THEN 1.0 ELSE (@NowMin - 600) / 660.0 END;
DECLARE @FyStart DATE = DATEFROMPARTS(YEAR(@Today) - CASE WHEN MONTH(@Today) < 4 THEN 1 ELSE 0 END, 4, 1);

/* ---------- wipe (child -> parent) ---------- */
DELETE core.SalesLine; DELETE core.SalesHeader; DELETE core.SalesDaily; DELETE core.ChannelDaily; DELETE core.OnlineOrder; DELETE core.CounterShift; DELETE core.PosException;
DELETE core.StoreChecklist; DELETE core.OpsDaily; DELETE core.StockLedger; DELETE core.StockPosition; DELETE core.SizeAvailability; DELETE core.StockCountLine; DELETE core.StockCount;
DELETE core.StockTransferRequest; DELETE core.StockAdjustment; DELETE core.PurchaseOrderLine; DELETE core.Grn; DELETE core.PurchaseOrder; DELETE core.PurchaseRequisition;
DELETE core.SupplierPerformance; DELETE core.PurchasePriceHistory; DELETE core.PurchaseDaily; DELETE core.WmsTask; DELETE core.WarehouseZone; DELETE core.Shipment;
DELETE core.Voucher; DELETE core.PartyTxn; DELETE core.BankStatementLine; DELETE core.CloseChecklist; DELETE core.Budget; DELETE core.GstReturn; DELETE core.EInvoice; DELETE core.EWayBill;
DELETE core.ItcRecon; DELETE core.ComplianceCalendar; DELETE core.Attendance; DELETE core.PayrollLine; DELETE core.PayrollRun; DELETE core.Roster; DELETE core.EmployeeSales;
DELETE core.CustomerRfm; DELETE core.CohortRetention; DELETE core.LoyaltyLedger; DELETE core.ConsentEvent; DELETE core.Promotion; DELETE core.Campaign; DELETE core.SmsLog;
DELETE core.MessageTemplate; DELETE core.SmsGateway; DELETE core.MailConfig; DELETE core.AddressBook; DELETE core.ServiceCase; DELETE core.RiskEvent; DELETE core.Incident;
DELETE core.RiskRegister; DELETE core.EnergyMonthly; DELETE core.Employee; DELETE core.Customer; DELETE core.Supplier; DELETE core.Item; DELETE core.Division;
DELETE core.LedgerAccount; DELETE core.Branch;
DELETE dash.ApprovalRequest; DELETE dash.AgentRun; DELETE dash.DashboardRefreshLog;

/* ---------- tally ---------- */
IF OBJECT_ID('tempdb..#N') IS NOT NULL DROP TABLE #N;
SELECT TOP (60000) ROW_NUMBER() OVER(ORDER BY (SELECT NULL)) AS n INTO #N FROM sys.all_objects a CROSS JOIN sys.all_objects b;
CREATE UNIQUE CLUSTERED INDEX IX_N ON #N(n);

/* ---------- branches ---------- */
INSERT core.Branch(BranchId,BranchCode,Name,Area,Address,City,SqFt,OpenedOn,FootfallSource,FootfallLastReadingAt,BaseDailySales,GrowthRate)
VALUES (1,'BMS10001','SITE 01','Nagole','2-4-649, Nagole X Road, Nagole','Hyderabad',6200,'2019-06-12','Door sensor (IR)',SYSUTCDATETIME(),182000,.19),
       (2,'BMS10002','SITE 02','Kothapet','16-11-740, Kothapet Main Road','Hyderabad',4800,'2020-02-01','Door sensor (IR)',SYSUTCDATETIME(),141000,.22),
       (3,'BMS10003','SITE 03','Hayathnagar','3-71, NH-65, Hayathnagar','Hyderabad',4100,'2021-01-15','Door sensor (IR)',DATEADD(HOUR,-3,SYSUTCDATETIME()),112000,.15),
       (4,'BMS10004','SITE 04','Rampally','Plot 22, Rampally X Roads','Medchal',3600,DATEADD(MONTH,-11,@Today),'Door sensor (IR)',SYSUTCDATETIME(),88000,.31),
       (5,'BMS10005','SITE 05','Karimnagar','Tower Circle, Karimnagar','Karimnagar',5200,'2018-09-01','POS bill proxy',SYSUTCDATETIME(),128000,.12),
       (6,'BMS10006','SITE 06','Mancherial','Bellampalli Road, Mancherial','Mancherial',3900,'2020-11-20','Door sensor (IR)',SYSUTCDATETIME(),79000,-.07);

/* ---------- divisions & items ---------- */
INSERT core.Division VALUES (1,'WOMENS'),(2,'TEXTILES'),(3,'KIDS'),(4,'ACCESSORIES'),(5,'PERFUMES');
;WITH src(DivisionId,ItemName,Brand1,Brand2,MrpLo,MrpHi,Hsn,Gst) AS (SELECT * FROM (VALUES
 (1,'PLAZO','Saanvi','Mystique',299,1499,'6204',5),(1,'CHICKEN PLAZO','Saanvi','Rangoli',399,1799,'6204',5),(1,'SHORT TOP','Mystique','Rangoli',299,1299,'6206',5),
 (1,'KURTI','Saanvi','Rangoli',499,2499,'6204',5),(1,'LEGGINGS','Mystique','Saanvi',199,699,'6104',5),(1,'SAREE','Rangoli','Saanvi',899,3499,'5407',5),
 (1,'LEHENGA','Rangoli','Mystique',1499,3499,'6204',12),(1,'DUPATTA','Saanvi','Rangoli',199,899,'6214',5),(1,'PALAZZO SET','Mystique','Saanvi',799,2499,'6204',5),
 (2,'T SHIRTS','UrbanThread','Classico',249,999,'6109',5),(2,'FORMAL WEAR','Classico','UrbanThread',799,2999,'6205',5),(2,'SHIRTING','Classico','Nexa Denim',399,1499,'5208',5),
 (2,'SUITING','Classico','UrbanThread',999,2999,'5112',12),(2,'JEANS','Nexa Denim','UrbanThread',699,2499,'6203',5),(2,'TRACK PANT','UrbanThread','Nexa Denim',299,999,'6103',5),
 (3,'KIDS FROCK','Littlebee','Tiny Tots',299,1299,'6209',5),(3,'KIDS T SHIRT','Tiny Tots','Littlebee',199,599,'6109',5),(3,'KIDS JEANS','Littlebee','Tiny Tots',399,999,'6203',5),
 (3,'BABY SET','Tiny Tots','Littlebee',349,1199,'6111',5),(3,'KIDS ETHNIC','Littlebee','Tiny Tots',499,1899,'6209',5),
 (4,'HANDBAG','Kraft Leather','Vista',499,3999,'4202',12),(4,'WALLET','Kraft Leather','Vista',199,1499,'4202',12),(4,'BELT','Vista','Kraft Leather',149,999,'4203',12),
 (4,'SUNGLASSES','Vista','Kraft Leather',299,2499,'9004',12),(4,'WATCH','Vista','Kraft Leather',599,4999,'9102',18),
 (5,'DEO','Aromatica','Oud House',199,499,'3307',18),(5,'PERFUME EDP','Aromatica','Oud House',499,2499,'3303',18),(5,'BODY MIST','Aromatica','Oud House',249,899,'3307',18),(5,'ATTAR','Oud House','Aromatica',299,1499,'3303',18)) v(a,b,c,d,e,f,g,h)),
x AS (SELECT s.*, v.n AS Variant FROM src s CROSS JOIN (VALUES(1),(2),(3)) v(n) WHERE v.n <= 2 + CASE WHEN dash.fn_R(CONCAT('iv',s.ItemName)) < .5 THEN 1 ELSE 0 END)
INSERT core.Item(ItemId,ItemCode,ItemName,Brand,DivisionId,Mrp,CostRate,Hsn,GstRate,CreatedOn)
SELECT ROW_NUMBER() OVER(ORDER BY DivisionId, ItemName, Variant),
       CONCAT('11210', 19560 + ROW_NUMBER() OVER(ORDER BY DivisionId, ItemName, Variant)),
       ItemName, CASE WHEN Variant = 2 THEN Brand2 ELSE Brand1 END, DivisionId,
       ROUND((MrpLo + dash.fn_R(CONCAT('mrp',ItemName,Variant)) * (MrpHi - MrpLo)) / 10, 0) * 10 - 1,
       0, Hsn, Gst, DATEADD(DAY, -CAST(12 + dash.fn_R(CONCAT('age',ItemName,Variant)) * 410 AS INT), @Today)
FROM x;
UPDATE core.Item SET CostRate = ROUND(Mrp * (0.50 + dash.fn_R(CONCAT('cost',ItemId)) * 0.16), 2);
/* items that will not sell (dead stock) */
IF OBJECT_ID('tempdb..#Dead') IS NOT NULL DROP TABLE #Dead;
SELECT ItemId INTO #Dead FROM core.Item WHERE dash.fn_R(CONCAT('dead',ItemId)) < 0.08;
IF OBJECT_ID('tempdb..#Pool') IS NOT NULL DROP TABLE #Pool;
SELECT ROW_NUMBER() OVER(ORDER BY i.ItemId) AS rn, i.ItemId, i.Mrp, i.CostRate, i.GstRate,
       /* popularity weight: some items are much faster */ POWER(dash.fn_R(CONCAT('vel',i.ItemId)), 1.7) AS Vel
INTO #Pool FROM core.Item i WHERE i.ItemId NOT IN (SELECT ItemId FROM #Dead);
DECLARE @PoolN INT = (SELECT COUNT(*) FROM #Pool);
DECLARE @AvgBasket FLOAT = (SELECT AVG(Mrp) * 0.92 * 1.45 * 2.0 FROM #Pool);   -- avg item x avg qty x avg lines

/* ---------- customers ---------- */
INSERT core.Customer(CustomerId,CustomerCode,Name,CustomerType,Location,Mobile,Email,CreditLimit,LoyaltyPoints,HomeBranchId,SmsConsent,WhatsAppConsent,EmailConsent,CreatedOn)
SELECT ROW_NUMBER() OVER(ORDER BY v.ord), CONCAT('CU',1000 + v.ord), v.Name, v.Typ, v.Loc,
       CONCAT(70 + CAST(dash.fn_R(CONCAT('m1',v.ord)) * 29 AS INT), 10000000 + CAST(dash.fn_R(CONCAT('m2',v.ord)) * 89999999 AS INT)),
       LOWER(LEFT(REPLACE(REPLACE(v.Name,' ',''),'-',''),12)) + '@gmail.com',
       CASE WHEN v.Typ='Dealer' THEN 300000 + CAST(dash.fn_R(CONCAT('cl',v.ord))*5 AS INT)*100000 ELSE 50000 + CAST(dash.fn_R(CONCAT('cl',v.ord))*15 AS INT)*10000 END,
       0, 1 + CAST(dash.fn_R(CONCAT('hb',v.ord))*6 AS INT), 1, 1, 1, DATEADD(DAY,-400 - v.ord*20,@Today)
FROM (VALUES (1,'Balaji Enterprises','Dealer','Mahbubnagar'),(2,'Balaji Enterprises - Br','Direct','Mahbubnagar'),(3,'Sai Sree Enterprises-Kodad','Dealer','Kodad'),(4,'Sri Sadguru Sai Traders-Jcl','Dealer','Jadcherla'),
 (5,'Sree Padmavathi Retail','Dealer','Suryapet'),(6,'Sri Sai Navitha Traders','Dealer','Nalgonda'),(7,'Ab Enterprises','Direct','Hyderabad'),(8,'Haneesh Enterprises','Direct','Warangal'),
 (9,'Msd Retail-H.Puram','Dealer','Hyderabad'),(10,'Nikhil','Direct','Hyderabad'),(11,'Sai Sree Fashions-Kodad','Direct','Kodad'),(12,'Sai Sree Fashions-Miryalaguda','Direct','Miryalaguda'),
 (13,'Sai Sri Fashions-Nalgonda','Direct','Nalgonda'),(14,'S D Fashion-Karimnagar','Dealer','Karimnagar'),(15,'S D Fashions-Mancherial','Dealer','Mancherial'),(16,'Msd Retail-Nagole','Dealer','Hyderabad'),
 (17,'Msd Trends-Rampally','Dealer','Hyderabad'),(18,'Msd Fashions-Kothapet','Dealer','Hyderabad'),(19,'Sree Baala Mokshagna','Direct','Khammam'),(20,'Alwajid Trends','Dealer','Siddipet'),
 (21,'Sree Mahalakshmi Fashions','Direct','Warangal'),(22,'Gayathri Retailers','Dealer','Suryapet'),(23,'Sri Anjaneya Enterprises','Dealer','Kodad'),(24,'As Fashions','Direct','Hyderabad'),
 (25,'Abhinandan Garments','Dealer','Nalgonda'),(26,'Roshan Jameer','Direct','Hyderabad')) v(ord,Name,Typ,Loc);
;WITH fn AS (SELECT * FROM (VALUES(1,'Ravi'),(2,'Sravani'),(3,'Lakshmi'),(4,'Kiran'),(5,'Anitha'),(6,'Suresh'),(7,'Praveen'),(8,'Divya'),(9,'Mahesh'),(10,'Swathi'),(11,'Naveen'),(12,'Keerthi'),
   (13,'Rajesh'),(14,'Pooja'),(15,'Venkat'),(16,'Harika'),(17,'Srinivas'),(18,'Bhavana'),(19,'Arjun'),(20,'Sneha'),(21,'Ramesh'),(22,'Madhavi'),(23,'Sai'),(24,'Pavani'),(25,'Vamsi'),(26,'Deepika'),
   (27,'Karthik'),(28,'Shirisha'),(29,'Anil'),(30,'Mounika')) v(i,f)),
 ln AS (SELECT * FROM (VALUES(1,'Reddy'),(2,'Kumar'),(3,'Rao'),(4,'Goud'),(5,'Naidu'),(6,'Sharma'),(7,'Varma'),(8,'Chowdary'),(9,'Yadav'),(10,'Patel'),(11,'Shaik'),(12,'Babu'),(13,'Devi'),(14,'Prasad'),(15,'Murthy')) v(i,l))
INSERT core.Customer(CustomerId,CustomerCode,Name,CustomerType,Location,Mobile,Email,CreditLimit,LoyaltyPoints,HomeBranchId,SmsConsent,WhatsAppConsent,EmailConsent,CreatedOn)
SELECT 26 + n.n, CONCAT('MB',50000 + n.n), CONCAT(fn.f,' ',ln.l), 'Member',
       CHOOSE(1 + CAST(dash.fn_R(CONCAT('ml',n.n))*5 AS INT),'Hyderabad','Hyderabad','Medchal','Karimnagar','Mancherial'),
       CONCAT(70 + CAST(dash.fn_R(CONCAT('mm1',n.n))*29 AS INT), 10000000 + CAST(dash.fn_R(CONCAT('mm2',n.n))*89999999 AS INT)),
       LOWER(CONCAT(fn.f,'.',ln.l,n.n,'@gmail.com')), 0, 40 + CAST(dash.fn_R(CONCAT('pt',n.n))*4800 AS INT),
       1 + CAST(dash.fn_R(CONCAT('mb',n.n))*6 AS INT),
       CASE WHEN dash.fn_R(CONCAT('cs',n.n)) < .72 THEN 1 ELSE 0 END, CASE WHEN dash.fn_R(CONCAT('cw',n.n)) < .48 THEN 1 ELSE 0 END, CASE WHEN dash.fn_R(CONCAT('ce',n.n)) < .31 THEN 1 ELSE 0 END,
       DATEADD(DAY,-CAST(dash.fn_R(CONCAT('cc',n.n))*900 AS INT),@Today)
FROM #N n JOIN fn ON fn.i = 1 + (n.n * 7) % 30 JOIN ln ON ln.i = 1 + (n.n * 11) % 15 WHERE n.n <= 400;
DECLARE @CustN INT = (SELECT COUNT(*) FROM core.Customer);

/* ---------- suppliers ---------- */
INSERT core.Supplier(SupplierId,SupplierCode,Name,SupplierType,City,Mobile,Email,Gstin,LeadDays,MainDivisionId,CreatedOn)
SELECT v.i, CONCAT('SU',2000+v.i), v.Name, CASE WHEN dash.fn_R(CONCAT('st',v.i)) < .82 THEN 'Registered' ELSE 'Unregistered' END,
       CHOOSE(1 + CAST(dash.fn_R(CONCAT('sc',v.i))*10 AS INT),'Mumbai','Surat','Kolkata','Delhi','Tiruppur','Ludhiana','Hyderabad','Ahmedabad','Jaipur','Bengaluru'),
       CONCAT('98', 10000000 + CAST(dash.fn_R(CONCAT('sm',v.i))*89999999 AS INT)), CONCAT('sales@', LOWER(LEFT(REPLACE(REPLACE(v.Name,' ',''),'.',''),10)),'.com'),
       CONCAT('36AA', 1000 + v.i * 37, 'Z', v.i % 9), 4 + CAST(dash.fn_R(CONCAT('ld',v.i))*17 AS INT), 1 + CAST(dash.fn_R(CONCAT('sd',v.i))*5 AS INT),
       DATEADD(DAY,-300 - CAST(dash.fn_R(CONCAT('sx',v.i))*2300 AS INT),@Today)
FROM (VALUES (1,'Balaji Enterprises'),(2,'Shavli'),(3,'Shubh Laxmi Garments'),(4,'Rameshwar Trading Co'),(5,'Fashion Forecast'),(6,'Sunkey Kids'),(7,'Kishan Creation'),(8,'Mb Incorporated'),
 (9,'Popees Baby Care'),(10,'Krishi Apparel'),(11,'Durga Marketing'),(12,'Little Baby'),(13,'D.Gokuldas'),(14,'Zeel Fashion'),(15,'Havok Clothings'),(16,'Swati Apparel'),(17,'Ks Garments'),
 (18,'Utkarsh Creation'),(19,'Western Apparels'),(20,'Ruchi Creation'),(21,'Sv Apparels'),(22,'Vaishnavi Marketing'),(23,'Fashion City'),(24,'Frienz Fashion'),(25,'Large Circle Enterprises'),
 (26,'Ss Creations'),(27,'Universal Corporation'),(28,'Rich Creation'),(29,'Alok Ashish Gartex Llp'),(30,'Durga Enterprises'),(31,'Rasi Creation'),(32,'Sm Rotoflex'),(33,'Shree Agencies'),
 (34,'Ramkrishna Garments'),(35,'Sonu Creations'),(36,'Akel Apparel'),(37,'Casa De Gorras Fashion'),(38,'Dakshin Corporation'),(39,'S V Saree House'),(40,'Bharat Traders'),(41,'S D Fashion'),
 (42,'Adarsh Enterprises'),(43,'Neeta Enterprises'),(44,'A B Clothing Co'),(45,'Pal Enterprise'),(46,'Om Fabrics'),(47,'J.Tex'),(48,'Naina Fashions'),(49,'Sneha Enterprises')) v(i,Name);

/* ---------- employees (cashier login 'counter2.site01' mapped to Counter C2 at SITE 01) ---------- */
IF OBJECT_ID('tempdb..#D') IS NOT NULL DROP TABLE #D;
SELECT * INTO #D FROM (VALUES (1,'Asst. Manager','Sales','Front Desk',28000,38000),(2,'Floor Supervisor','Sales','Womens',20000,26000),(3,'Sales Executive','Sales','Womens',13500,18500),
 (4,'Sales Executive','Sales','Kids',13500,18500),(5,'Sales Executive','Sales','Textiles',13500,18500),(6,'Cashier','Billing','Front Desk',15000,21000),(7,'Stock Keeper','Stores','Back Office',14000,19000),
 (8,'Tailor','Alteration','Back Office',14000,20000)) v(k,Desig,Dept,Sec,SalLo,SalHi);
;WITH slots AS (SELECT b.BranchId, n.n AS Slot FROM core.Branch b JOIN #N n ON n.n <= CAST(ROUND(b.SqFt / 650.0, 0) AS INT))
INSERT core.Employee(EmployeeId,EmpCode,Name,BranchId,Department,Designation,Section,ShiftCode,EmploymentType,MonthlySalary,JoinDate,LoginName)
SELECT ROW_NUMBER() OVER(ORDER BY s.BranchId, s.Slot), CONCAT('EP',10000 + ROW_NUMBER() OVER(ORDER BY s.BranchId, s.Slot)),
       UPPER(CONCAT(CHOOSE(1 + (s.BranchId * 7 + s.Slot * 3) % 20,'Ravi','Sravani','Lakshmi','Kiran','Anitha','Suresh','Praveen','Divya','Mahesh','Swathi','Naveen','Keerthi','Rajesh','Pooja','Venkat','Harika','Srinivas','Bhavana','Arjun','Sneha'),' ',
              CHOOSE(1 + (s.BranchId * 5 + s.Slot) % 12,'Reddy','Kumar','Rao','Goud','Naidu','Sharma','Varma','Chowdary','Yadav','Patel','Shaik','Murthy'))),
       s.BranchId,
       CASE WHEN s.Slot = 1 THEN 'Admin' ELSE d.Dept END, CASE WHEN s.Slot = 1 THEN 'Store Manager' ELSE d.Desig END, CASE WHEN s.Slot = 1 THEN 'Back Office' ELSE d.Sec END,
       CHOOSE(1 + CAST(dash.fn_R(CONCAT('sh',s.BranchId,s.Slot))*4 AS INT),'General','General','Morning','Evening'),
       CHOOSE(1 + CAST(dash.fn_R(CONCAT('et',s.BranchId,s.Slot))*5 AS INT),'Permanent','Permanent','Permanent','Contract','Probation'),
       CASE WHEN s.Slot = 1 THEN 42000 + CAST(dash.fn_R(CONCAT('sl',s.BranchId))*20 AS INT)*1000 ELSE d.SalLo + CAST(dash.fn_R(CONCAT('sa',s.BranchId,s.Slot)) * (d.SalHi - d.SalLo) / 500 AS INT) * 500 END,
       DATEADD(DAY,-60 - CAST(dash.fn_R(CONCAT('dj',s.BranchId,s.Slot))*2300 AS INT),@Today), NULL
FROM slots s JOIN #D d ON d.k = 1 + (s.Slot * 3 + s.BranchId) % 8;
DECLARE @E INT = (SELECT MAX(EmployeeId) FROM core.Employee);
UPDATE core.Employee SET Name = 'ROSHAN JAMEER', LoginName = 'site01@msdfashions.in' WHERE BranchId = 1 AND Designation = 'Store Manager';
INSERT core.Employee(EmployeeId,EmpCode,Name,BranchId,Department,Designation,Section,ShiftCode,EmploymentType,MonthlySalary,JoinDate,LoginName) VALUES
 (@E+1,CONCAT('EP',10001+@E),'SRAVANI KOTHA',1,'Billing','Cashier','Front Desk','General','Permanent',19500,'2023-01-03','counter2.site01'),
 (@E+2,CONCAT('EP',10002+@E),'PRASAD MURTHY',NULL,'Accounts','Accounts Manager','HO','General','Permanent',55000,'2020-04-01','accounts@msdfashions.in'),
 (@E+3,CONCAT('EP',10003+@E),'DIVYA RAO',NULL,'HR','HR Manager','HO','General','Permanent',42000,'2022-07-15','hr@msdfashions.in'),
 (@E+4,CONCAT('EP',10004+@E),'KIRAN GOUD',NULL,'Purchase','Purchase Manager','HO','General','Permanent',52000,'2021-03-10','purchase@msdfashions.in'),
 (@E+5,CONCAT('EP',10005+@E),'VENKAT NAIDU',NULL,'Stores','Inventory Controller','Central WH','General','Permanent',46000,'2021-08-01','stores@msdfashions.in');
UPDATE core.Employee SET ExitDate = DATEADD(DAY,-CAST(dash.fn_R(CONCAT('ex',EmployeeId))*85 AS INT),@Today), IsActive = 0
WHERE EmployeeId IN (SELECT TOP 4 EmployeeId FROM core.Employee WHERE Designation LIKE 'Sales Executive' ORDER BY dash.fn_R(CONCAT('exit',EmployeeId)));

/* ---------- daily sales: synthetic history (days 31..730) ---------- */
IF OBJECT_ID('tempdb..#Days') IS NOT NULL DROP TABLE #Days;
SELECT n.n - 1 AS DaysAgo, DATEADD(DAY, -(n.n - 1), @Today) AS Dt INTO #Days FROM #N n WHERE n.n <= 731;
IF OBJECT_ID('tempdb..#Exp') IS NOT NULL DROP TABLE #Exp;
SELECT b.BranchId, d.Dt, d.DaysAgo,
       b.BaseDailySales * POWER(CAST(1 + b.GrowthRate AS FLOAT), -d.DaysAgo / 365.0)
       * CHOOSE(DATEDIFF(DAY,'19000107',d.Dt) % 7 + 1, 1.36,.84,.81,.87,.90,1.00,1.21)
       * CHOOSE(MONTH(d.Dt), 1.06,1.02,.97,.95,1.04,.90,.86,.92,.96,1.03,1.10,1.08)
       * (1 + ISNULL((SELECT SUM(f.Lift * EXP(-0.5 * SQUARE(DATEDIFF(DAY, DATEADD(DAY,-2,f.FestDate), d.Dt) * 1.0 / f.WidthDays)))
                     FROM core.FestivalCalendar f WHERE ABS(DATEDIFF(DAY, f.FestDate, d.Dt)) < 40), 0))
       * (1 + 0.15 * (dash.fn_R(CONCAT('n1',b.BranchId,d.Dt)) + dash.fn_R(CONCAT('n2',b.BranchId,d.Dt)) + dash.fn_R(CONCAT('n3',b.BranchId,d.Dt)) - 1.5))
       * CASE WHEN b.BranchId = 3 AND d.DaysAgo = 20 THEN 0.42 ELSE 1 END       -- POS outage anomaly
       * CASE WHEN b.BranchId = 6 AND d.DaysAgo < 21 THEN 0.90 ELSE 1 END       -- local decline
       * CASE WHEN d.DaysAgo = 0 THEN @TodayFrac ELSE 1 END AS ExpGross
INTO #Exp FROM core.Branch b CROSS JOIN #Days d WHERE d.Dt >= b.OpenedOn;

INSERT core.SalesDaily(BranchId,BizDate,GrossSales,ReturnsValue,CashDiscount,CardDiscount,MarkdownValue,Bills,Units,Cogs,Shrinkage,Footfall,KbSales,Commission)
SELECT e.BranchId, e.Dt, ROUND(e.ExpGross,2),
       ROUND(e.ExpGross * (0.014 + dash.fn_R(CONCAT('rr',e.BranchId,e.Dt))*0.014),2),
       ROUND(e.ExpGross * (0.012 + dash.fn_R(CONCAT('cd',e.BranchId,e.Dt))*0.010),2),
       ROUND(e.ExpGross * (0.010 + dash.fn_R(CONCAT('kd',e.BranchId,e.Dt))*0.008),2),
       ROUND(e.ExpGross * (0.050 + dash.fn_R(CONCAT('md',e.BranchId,e.Dt))*0.035),2),
       CAST(ROUND(e.ExpGross / @AvgBasket, 0) AS INT), CAST(ROUND(e.ExpGross / @AvgBasket * 2.9, 0) AS INT),
       ROUND(e.ExpGross * (0.600 + dash.fn_R(CONCAT('cg',e.BranchId,e.Dt))*0.030),2),
       ROUND(e.ExpGross * (0.006 + dash.fn_R(CONCAT('sk',e.BranchId,e.Dt))*0.005),2),
       CAST(ROUND(e.ExpGross / @AvgBasket * (2.5 + dash.fn_R(CONCAT('ff',e.BranchId,e.Dt))*0.7), 0) AS INT),
       ROUND(e.ExpGross * 0.04,2), ROUND(e.ExpGross * 0.012,2)
FROM #Exp e WHERE e.DaysAgo > 30;

/* ---------- invoices for the last 31 days (then rolled up into SalesDaily) ---------- */
IF OBJECT_ID('tempdb..#H') IS NOT NULL DROP TABLE #H;
SELECT ROW_NUMBER() OVER(ORDER BY e.BranchId, e.Dt, t.n) AS SalesId, e.BranchId, e.Dt, e.DaysAgo, t.n AS Seq
INTO #H FROM #Exp e JOIN #N t ON t.n <= CAST(ROUND(e.ExpGross / @AvgBasket, 0) AS INT) WHERE e.DaysAgo <= 30;
INSERT core.SalesHeader(SalesId,InvoiceNo,BranchId,CounterCode,CashierLogin,InvoiceAt,CustomerId,GrossAmount,DiscountAmount,NetAmount,TaxAmount,PaymentMode,Status,IsB2B)
SELECT h.SalesId, CONCAT('SI',RIGHT(b.BranchCode,2),'C',100000 + h.SalesId), h.BranchId, x.Ctr,
       CASE WHEN h.BranchId = 1 AND x.Ctr = 'C2' THEN 'counter2.site01' END,
       DATEADD(MINUTE, CASE WHEN h.DaysAgo = 0 THEN 600 + CAST(dash.fn_R(CONCAT('tm',h.SalesId)) * (@NowMin - 600) AS INT)
                            ELSE 600 + CAST(dash.fn_R(CONCAT('tm',h.SalesId)) * 660 AS INT) END, CAST(h.Dt AS DATETIME2)),
       CASE WHEN dash.fn_R(CONCAT('cu',h.SalesId)) < .55 THEN 27 + CAST(dash.fn_R(CONCAT('cx',h.SalesId)) * (@CustN - 27) AS INT)
            WHEN dash.fn_R(CONCAT('cu',h.SalesId)) > .985 THEN 1 + CAST(dash.fn_R(CONCAT('dl',h.SalesId)) * 26 AS INT) END,
       0,0,0,0,
       CHOOSE(1 + CAST(dash.fn_R(CONCAT('pm',h.SalesId))*4 AS INT),'UPI','UPI','Card','Cash'),
       CASE WHEN dash.fn_R(CONCAT('st',h.SalesId)) < CASE WHEN h.BranchId = 2 AND x.Ctr = 'C3' THEN 0.09 ELSE 0.012 END THEN 'Voided'
            WHEN dash.fn_R(CONCAT('st',h.SalesId)) > CASE WHEN h.BranchId = 2 AND h.DaysAgo = 8 THEN 0.90 ELSE 0.978 END THEN 'Returned' ELSE 'Completed' END,
       CASE WHEN dash.fn_R(CONCAT('cu',h.SalesId)) > .985 THEN 1 ELSE 0 END
FROM #H h JOIN core.Branch b ON b.BranchId = h.BranchId
CROSS APPLY (SELECT CONCAT('C', 1 + CAST(dash.fn_R(CONCAT('ct',h.SalesId)) * 4 AS INT)) AS Ctr) x;
/* lines: popular items picked more often (inverse-CDF on velocity rank) */
INSERT core.SalesLine(SalesId,LineNo,ItemId,Qty,Rate,Amount,GstRate,CostRate)
SELECT h.SalesId, t.n, p.ItemId, q.Qty, r.Rate, ROUND(q.Qty * r.Rate, 2), p.GstRate, p.CostRate
FROM #H h JOIN #N t ON t.n <= 1 + CAST(dash.fn_R(CONCAT('nl',h.SalesId)) * 3 AS INT)
CROSS APPLY (SELECT 1 + CAST(POWER(dash.fn_R(CONCAT('it',h.SalesId,'-',t.n)), 1.6) * @PoolN AS INT) AS rn) k
JOIN #Pool p ON p.rn = CASE WHEN k.rn > @PoolN THEN @PoolN ELSE k.rn END
CROSS APPLY (SELECT CASE WHEN dash.fn_R(CONCAT('q',h.SalesId,t.n)) < .62 THEN 1 WHEN dash.fn_R(CONCAT('q',h.SalesId,t.n)) < .9 THEN 2 ELSE 3 END AS Qty) q
CROSS APPLY (SELECT ROUND(p.Mrp * (0.86 + dash.fn_R(CONCAT('rt',h.SalesId,t.n)) * 0.12), 2) AS Rate) r;
;WITH s AS (SELECT SalesId, SUM(Amount) AS Gross, SUM(Amount * GstRate / (100 + GstRate)) AS Tax FROM core.SalesLine GROUP BY SalesId)
UPDATE h SET GrossAmount = s.Gross,
             DiscountAmount = CASE WHEN dash.fn_R(CONCAT('ds',h.SalesId)) < .3 THEN ROUND(s.Gross * .05, 2) ELSE 0 END
FROM core.SalesHeader h JOIN s ON s.SalesId = h.SalesId;
UPDATE core.SalesHeader SET NetAmount = GrossAmount - DiscountAmount, TaxAmount = ROUND((GrossAmount - DiscountAmount) * 0.05 / 1.05, 2);
DECLARE @F30 DATE = DATEADD(DAY,-30,@Today);
EXEC dash.usp_RebuildSalesDaily @From = @F30, @To = @Today;
UPDATE d SET Footfall = CAST(ROUND(d.Bills * (2.5 + dash.fn_R(CONCAT('ff',d.BranchId,d.BizDate))*0.7),0) AS INT),
             Shrinkage = ROUND(d.GrossSales * (0.006 + dash.fn_R(CONCAT('sk',d.BranchId,d.BizDate))*0.005),2),
             MarkdownValue = ROUND(d.GrossSales * (0.050 + dash.fn_R(CONCAT('md',d.BranchId,d.BizDate))*0.035),2),
             KbSales = ROUND(d.GrossSales*0.04,2), Commission = ROUND(d.GrossSales*0.012,2)
FROM core.SalesDaily d WHERE d.BizDate >= @F30;
/* SITE 03 door sensor stale today -> footfall unknown (NULL, never zero) */
UPDATE core.SalesDaily SET Footfall = NULL WHERE BranchId = 3 AND BizDate = @Today;

/* ---------- channels & online orders ---------- */
INSERT core.ChannelDaily(BizDate,Channel,NetSales,Orders,Cancelled,CommissionPct,FeePct,Settled)
SELECT d.BizDate, c.Channel, ROUND(d.Net * c.Sh * POWER(CAST(1 + c.G AS FLOAT), -DATEDIFF(DAY,d.BizDate,@Today)/365.0), 2),
       CAST(ROUND(d.Net * c.Sh * POWER(CAST(1 + c.G AS FLOAT), -DATEDIFF(DAY,d.BizDate,@Today)/365.0) / c.Aov, 0) AS INT),
       CAST(ROUND(d.Net * c.Sh / c.Aov * 0.081, 0) AS INT), c.Comm, c.Fee,
       ROUND(d.Net * c.Sh * (1 - c.Comm - c.Fee) * CASE WHEN DATEDIFF(DAY,d.BizDate,@Today) < 7 THEN 0.4 ELSE 0.995 END, 2)
FROM (SELECT BizDate, SUM(GrossSales - ReturnsValue) AS Net FROM core.SalesDaily GROUP BY BizDate) d
CROSS JOIN (VALUES ('POS',1.0,0.12,1500,0,0.009),('WEB',0.1026,0.46,1450,0.02,0.012),('MKT',0.0897,0.31,1450,0.18,0.025),('B2B',0.0897,0.05,45000,0,0)) c(Channel,Sh,G,Aov,Comm,Fee);
INSERT core.OnlineOrder(OrderId,OrderNo,Channel,OrderDate,CustomerId,Items,OrderValue,PaymentType,Status,Carrier,Awb,PromisedBy)
SELECT n.n, CONCAT(CASE WHEN n.n % 5 < 2 THEN 'WEB' ELSE 'MKT' END,'-26',7100 + n.n),
       CHOOSE(1 + n.n % 5,'Web store','Web store','Amazon','Flipkart','Myntra'), DATEADD(DAY,-CAST(dash.fn_R(CONCAT('od',n.n))*30 AS INT),@Today),
       27 + CAST(dash.fn_R(CONCAT('oc',n.n)) * (@CustN-27) AS INT), 1 + CAST(dash.fn_R(CONCAT('oi',n.n))*4 AS INT), ROUND(600 + POWER(dash.fn_R(CONCAT('ov',n.n)),1.5)*5200,0),
       CASE WHEN dash.fn_R(CONCAT('op',n.n)) < .7 THEN 'Prepaid' ELSE 'COD' END, s.St,
       CASE WHEN s.St IN ('Created','Paid','Cancelled') THEN NULL ELSE CHOOSE(1 + n.n % 3,'Delhivery','Blue Dart','Shiprocket') END,
       CASE WHEN s.St IN ('Created','Paid','Cancelled') THEN NULL ELSE CONCAT('AWB',880000 + n.n * 13) END,
       DATEADD(DAY, 2, DATEADD(DAY,-CAST(dash.fn_R(CONCAT('od',n.n))*30 AS INT),@Today))
FROM #N n CROSS APPLY (SELECT CHOOSE(1 + CAST(dash.fn_R(CONCAT('os',n.n))*10 AS INT),'Created','Paid','Picked','Packed','Dispatched','Delivered','Delivered','Delivered','Cancelled','RTO') AS St) s
WHERE n.n <= 180;

/* ---------- counter shifts & POS exceptions (derived from invoices) ---------- */
INSERT core.CounterShift(BranchId,CounterCode,CashierLogin,CashierName,BizDate,OpenedAt,ClosedAt,Bills,Sales,Units,AddOnBills,Voids,Refunds,Overrides,ExpectedCash,DeclaredCash,AvgCheckoutSec,AvgQueueSec,Target,UpiReconciled,CardBatchSettled)
SELECT h.BranchId, h.CounterCode, MAX(h.CashierLogin),
       CASE WHEN h.BranchId = 1 AND h.CounterCode = 'C2' THEN 'Sravani K' ELSE CONCAT(CHOOSE(1 + (h.BranchId*3 + ASCII(RIGHT(h.CounterCode,1))) % 10,'Ravi','Kiran','Anitha','Suresh','Divya','Mahesh','Swathi','Naveen','Pooja','Venkat'),' ',
            CHOOSE(1 + (h.BranchId + ASCII(RIGHT(h.CounterCode,1))) % 6,'R.','K.','G.','N.','S.','V.')) END,
       CAST(h.InvoiceAt AS DATE), DATEADD(MINUTE, 600 + h.BranchId, CAST(CAST(h.InvoiceAt AS DATE) AS DATETIME2)),
       CASE WHEN CAST(h.InvoiceAt AS DATE) < @Today THEN DATEADD(MINUTE, 1290, CAST(CAST(h.InvoiceAt AS DATE) AS DATETIME2)) END,
       SUM(CASE WHEN h.Status = 'Completed' THEN 1 ELSE 0 END), SUM(CASE WHEN h.Status = 'Completed' THEN h.NetAmount ELSE 0 END),
       SUM(CASE WHEN h.Status = 'Completed' THEN l.Units ELSE 0 END), SUM(CASE WHEN h.Status = 'Completed' AND l.Lines >= 2 THEN 1 ELSE 0 END),
       SUM(CASE WHEN h.Status = 'Voided' THEN 1 ELSE 0 END), SUM(CASE WHEN h.Status = 'Returned' THEN 1 ELSE 0 END),
       CAST(dash.fn_R(CONCAT('ov',h.BranchId,h.CounterCode,CAST(h.InvoiceAt AS DATE))) * CASE WHEN h.BranchId = 2 AND h.CounterCode = 'C3' THEN 10 ELSE 3 END AS INT),
       ROUND(SUM(CASE WHEN h.Status = 'Completed' AND h.PaymentMode = 'Cash' THEN h.NetAmount ELSE 0 END), 2), NULL,
       60 + CAST(dash.fn_R(CONCAT('ck',h.BranchId,h.CounterCode)) * 40 AS INT), 40 + CAST(dash.fn_R(CONCAT('qu',h.BranchId,h.CounterCode,CAST(h.InvoiceAt AS DATE))) * 120 AS INT),
       0, CASE WHEN CAST(h.InvoiceAt AS DATE) < @Today OR dash.fn_R(CONCAT('up',h.BranchId,h.CounterCode)) < .9 THEN 1 ELSE 0 END,
       CASE WHEN CAST(h.InvoiceAt AS DATE) < @Today OR dash.fn_R(CONCAT('cb',h.BranchId,h.CounterCode)) < .9 THEN 1 ELSE 0 END
FROM core.SalesHeader h CROSS APPLY (SELECT SUM(Qty) AS Units, COUNT(*) AS Lines FROM core.SalesLine sl WHERE sl.SalesId = h.SalesId) l
GROUP BY h.BranchId, h.CounterCode, CAST(h.InvoiceAt AS DATE);
UPDATE cs SET DeclaredCash = CASE WHEN cs.BizDate = @Today AND dash.fn_R(CONCAT('dc',cs.ShiftId)) < .35 THEN NULL
                                  ELSE cs.ExpectedCash + ROUND((dash.fn_R(CONCAT('cv',cs.ShiftId)) - .5) * CASE WHEN cs.BranchId = 2 AND cs.CounterCode = 'C3' THEN 2400 ELSE 500 END, 0) END,
              Target = ROUND(cs.Sales * (0.95 + dash.fn_R(CONCAT('tg',cs.ShiftId)) * 0.2) + 1, 0)
FROM core.CounterShift cs;
INSERT core.PosException(BranchId,CounterCode,UserName,EventAt,ExceptionType,InvoiceNo,Amount,Reason,ApprovedBy)
SELECT h.BranchId, h.CounterCode, ISNULL(cs.CashierName,'Cashier'), h.InvoiceAt, CASE WHEN h.Status = 'Voided' THEN 'Void' ELSE 'Refund' END, h.InvoiceNo, h.NetAmount,
       CASE WHEN h.Status = 'Voided' THEN CHOOSE(1 + h.SalesId % 3,'Wrong item scanned','Customer changed mind','Duplicate bill') ELSE CHOOSE(1 + h.SalesId % 3,'Size issue','Defect','No original bill') END,
       CASE WHEN h.SalesId % 10 < 7 THEN 'Store Manager' END
FROM core.SalesHeader h JOIN core.CounterShift cs ON cs.BranchId = h.BranchId AND cs.CounterCode = h.CounterCode AND cs.BizDate = CAST(h.InvoiceAt AS DATE)
WHERE h.Status IN ('Voided','Returned') AND h.InvoiceAt >= DATEADD(DAY,-7,@Today);
INSERT core.StoreChecklist(BranchId,BizDate,TaskName,SlaTime,Status,DoneAt)
SELECT b.BranchId, @Today, t.Task, t.Sla,
       CASE WHEN t.Ord >= 7 THEN 'Pending' WHEN dash.fn_R(CONCAT('ck',b.BranchId,t.Ord)) < CASE WHEN b.BranchId = 6 THEN .7 ELSE .9 END THEN 'Done' ELSE 'Late' END,
       CASE WHEN t.Ord < 7 THEN DATEADD(MINUTE, 600 + t.Ord * 30, CAST(@Today AS DATETIME2)) END
FROM core.Branch b CROSS JOIN (VALUES (1,'Store opening','10:00'),(2,'Cash float verified','10:15'),(3,'Visual merchandising','10:30'),(4,'Hygiene & fire exits','11:00'),
 (5,'Price-tag audit','14:00'),(6,'Trial-room check','2-hourly'),(7,'Closing cash declaration','21:30'),(8,'Night security handover','22:00')) t(Ord,Task,Sla);
/* Company View counters (classic screen) */
INSERT core.OpsDaily(BizDate,BranchId,Particular,SortOrder,TCount,TValue)
SELECT d.BizDate, d.BranchId, p.Particular, p.Ord,
       CASE p.Particular WHEN 'SALES' THEN d.Bills WHEN 'SALES RETURN' THEN CAST(d.Bills*0.022 AS INT) WHEN 'CASH DISCOUNT' THEN CAST(d.Bills*0.18 AS INT)
            WHEN 'CARD DISCOUNT' THEN CAST(d.Bills*0.11 AS INT) WHEN 'TOTAL SALES COMMISSION' THEN CAST(d.Bills*0.6 AS INT) WHEN 'KB SALES (Non-Barcode Sales)' THEN CAST(d.Bills*0.05 AS INT)
            WHEN 'UN OPENED BALES' THEN 225 ELSE CAST(dash.fn_R(CONCAT('op',d.BranchId,d.BizDate,p.Ord)) * p.MaxCnt AS INT) END,
       CASE p.Particular WHEN 'SALES' THEN d.GrossSales WHEN 'SALES RETURN' THEN d.ReturnsValue WHEN 'CASH DISCOUNT' THEN d.CashDiscount WHEN 'CARD DISCOUNT' THEN d.CardDiscount
            WHEN 'TOTAL SALES COMMISSION' THEN d.Commission WHEN 'KB SALES (Non-Barcode Sales)' THEN d.KbSales WHEN 'WB PURCHASE' THEN d.Cogs * 0.9
            WHEN 'BARCODE UPDATED VALUE (REDUCED)' THEN d.MarkdownValue * 0.2 WHEN 'BARCODE UPDATED VALUE (HIKED)' THEN d.MarkdownValue * 0.04
            ELSE ROUND(dash.fn_R(CONCAT('ov',d.BranchId,d.BizDate,p.Ord)) * p.MaxVal, 0) END
FROM core.SalesDaily d CROSS JOIN (VALUES (1,'COVERS IN',12,0),(2,'COVERS OPEN',9,0),(3,'LRS ENTERED',5,90000),(4,'LRS DELIVERED',4,60000),(5,'BALES OPENED',16,0),(6,'UN OPENED BALES',0,0),
 (7,'OUTSTANDING PAYMENTS',6,300000),(8,'PAYMENTS GIVEN',3,90000),(9,'NON GRN PAYMENTS',2,15000),(10,'NON SALE PAYMENTS',2,9000),(11,'SALES',0,0),(12,'SALES RETURN',0,0),
 (13,'TOTAL SALES COMMISSION',0,0),(14,'CASH DISCOUNT',0,0),(15,'CARD DISCOUNT',0,0),(16,'BARCODE UPDATED VALUE (REDUCED)',10,0),(17,'BARCODE UPDATED VALUE (HIKED)',3,0),
 (18,'KB SALES (Non-Barcode Sales)',0,0),(19,'SALES PR',2,3000),(20,'WB PURCHASE',2,0),(21,'SUPPLIER RETURN',1,8000),(22,'MASTER INFORMATION',3,0)) p(Ord,Particular,MaxCnt,MaxVal)
WHERE d.BizDate >= @F30;

/* ---------- stock position (sold30 from real invoice lines) & ledger ---------- */
INSERT core.StockPosition(BranchId,ItemId,OnHandQty,ReservedQty,Sold30Qty,LastSaleDate,FirstReceiptDate)
SELECT b.BranchId, i.ItemId,
       CASE WHEN d.ItemId IS NOT NULL THEN 10 + CAST(dash.fn_R(CONCAT('dq',b.BranchId,i.ItemId)) * 60 AS INT)
            WHEN dash.fn_R(CONCAT('so',b.BranchId,i.ItemId)) < .09 THEN CAST(dash.fn_R(CONCAT('sq',b.BranchId,i.ItemId)) * 3 AS INT)
            ELSE CAST(ROUND(ISNULL(s.Q,0) * (12 + dash.fn_R(CONCAT('cv',b.BranchId,i.ItemId)) * 110) / 30.0 + 4, 0) AS INT) END,
       0, ISNULL(s.Q,0),
       CASE WHEN d.ItemId IS NOT NULL THEN DATEADD(DAY,-95 - CAST(dash.fn_R(CONCAT('ls',i.ItemId)) * 320 AS INT),@Today) ELSE s.LastSale END,
       DATEADD(DAY,-12 - CAST(dash.fn_R(CONCAT('fr',b.BranchId,i.ItemId)) * 400 AS INT),@Today)
FROM core.Branch b CROSS JOIN core.Item i LEFT JOIN #Dead d ON d.ItemId = i.ItemId
LEFT JOIN (SELECT h.BranchId, l.ItemId, SUM(l.Qty) AS Q, MAX(CAST(h.InvoiceAt AS DATE)) AS LastSale FROM core.SalesHeader h JOIN core.SalesLine l ON l.SalesId = h.SalesId
           WHERE h.Status = 'Completed' GROUP BY h.BranchId, l.ItemId) s ON s.BranchId = b.BranchId AND s.ItemId = i.ItemId;
UPDATE core.StockPosition SET ReservedQty = FLOOR(OnHandQty * 0.035);
/* ledger: opening (day -31) + receipts + POS sales — closes exactly to OnHandQty */
INSERT core.StockLedger(BranchId,ItemId,EntryDate,DocType,DocNo,Party,InQty,OutQty)
SELECT h.BranchId, l.ItemId, CAST(h.InvoiceAt AS DATE), 'Sale', CONCAT('POS-', FORMAT(CAST(h.InvoiceAt AS DATE),'yyyyMMdd')), 'POS customers', 0, SUM(l.Qty)
FROM core.SalesHeader h JOIN core.SalesLine l ON l.SalesId = h.SalesId WHERE h.Status = 'Completed' GROUP BY h.BranchId, l.ItemId, CAST(h.InvoiceAt AS DATE);
INSERT core.StockLedger(BranchId,ItemId,EntryDate,DocType,DocNo,Party,InQty,OutQty)
SELECT sp.BranchId, sp.ItemId, DATEADD(DAY,-CAST(5 + dash.fn_R(CONCAT('gd',sp.BranchId,sp.ItemId))*20 AS INT),@Today), 'Purchase (GRN)',
       CONCAT('GRN10', 200 + sp.ItemId), (SELECT Name FROM core.Supplier WHERE SupplierId = 1 + sp.ItemId % 49), CEILING(sp.Sold30Qty * 0.6), 0
FROM core.StockPosition sp WHERE sp.Sold30Qty > 0;
INSERT core.StockLedger(BranchId,ItemId,EntryDate,DocType,DocNo,Party,InQty,OutQty)
SELECT sp.BranchId, sp.ItemId, DATEADD(DAY,-31,@Today), 'Opening Balance', 'OB', NULL,
       CASE WHEN x.Bal > 0 THEN x.Bal ELSE 0 END, CASE WHEN x.Bal < 0 THEN -x.Bal ELSE 0 END
FROM core.StockPosition sp CROSS APPLY (SELECT sp.OnHandQty - ISNULL((SELECT SUM(InQty - OutQty) FROM core.StockLedger sl WHERE sl.BranchId = sp.BranchId AND sl.ItemId = sp.ItemId),0) AS Bal) x;
INSERT core.SizeAvailability(DivisionId,SizeCode,AvailablePct)
SELECT d.DivisionId, s.Sz, ROUND(100 * CASE WHEN v.p < .3 THEN .3 WHEN v.p > .99 THEN .99 ELSE v.p END, 0)
FROM core.Division d CROSS JOIN (VALUES ('S',0),('M',1),('L',2),('XL',3),('XXL',4)) s(Sz,Ord)
CROSS APPLY (SELECT .92 - CASE WHEN d.DivisionId = 1 AND s.Sz IN ('L','XL') THEN .35 ELSE 0 END - CASE WHEN s.Sz = 'XXL' THEN .18 ELSE 0 END - dash.fn_R(CONCAT('sz',d.DivisionId,s.Sz)) * .12 AS p) v
WHERE d.DivisionId <= 3;
INSERT core.StockCount(CountId,BranchId,CountDate,CountType,Status)
SELECT b.BranchId, b.BranchId, DATEADD(DAY,-CAST(dash.fn_R(CONCAT('sc',b.BranchId))*20 AS INT),@Today), CASE WHEN b.BranchId % 2 = 0 THEN 'Category count' ELSE 'Cycle count (A-class)' END,
       CASE WHEN b.BranchId = 4 THEN 'Scheduled' ELSE 'Completed' END FROM core.Branch b;
INSERT core.StockCountLine(CountId,ItemId,SystemQty,CountedQty)
SELECT sp.BranchId, sp.ItemId, sp.OnHandQty,
       sp.OnHandQty + CASE WHEN dash.fn_R(CONCAT('cl',sp.BranchId,sp.ItemId)) < CASE WHEN sp.BranchId = 3 THEN .09 ELSE .04 END THEN -CEILING(dash.fn_R(CONCAT('cq',sp.BranchId,sp.ItemId))*4)
                          WHEN dash.fn_R(CONCAT('cl',sp.BranchId,sp.ItemId)) > .985 THEN 1 ELSE 0 END
FROM core.StockPosition sp WHERE sp.BranchId <> 4;

/* ---------- procurement ---------- */
INSERT core.PurchaseDaily(BranchId,BizDate,Amount,Qty,Discount)
SELECT d.BranchId, d.BizDate, ROUND(ISNULL(f.Cogs, d.Cogs) * 1.02 * CHOOSE(DATEDIFF(DAY,'19000107',d.BizDate) % 7 + 1, .3,1.6,.6,.7,1.5,1.0,.3) * (0.7 + dash.fn_R(CONCAT('pd',d.BranchId,d.BizDate))*0.6), 2),
       CAST(ISNULL(f.Cogs, d.Cogs) / 410 AS INT), ROUND(ISNULL(f.Cogs, d.Cogs) * 0.018, 2)
FROM core.SalesDaily d LEFT JOIN core.SalesDaily f ON f.BranchId = d.BranchId AND f.BizDate = DATEADD(DAY,10,d.BizDate);
INSERT core.SupplierPerformance(SupplierId,MonthStart,DeliveriesDue,OnTime,InFull,PurchaseValue,ReturnValue,Ppv,AvgMarginPct)
SELECT s.SupplierId, DATEADD(MONTH, -m.n + 1, DATEFROMPARTS(YEAR(@Today),MONTH(@Today),1)), x.Due,
       CAST(x.Due * (0.6 + dash.fn_R(CONCAT('ot',s.SupplierId)) * 0.38) AS INT), CAST(x.Due * (0.72 + dash.fn_R(CONCAT('fi',s.SupplierId)) * 0.27) AS INT),
       x.Val, ROUND(x.Val * (0.005 + dash.fn_R(CONCAT('rp',s.SupplierId)) * 0.065), 2),
       ROUND((dash.fn_R(CONCAT('pv',s.SupplierId)) - .35) * .08 * x.Val, 2), 0.28 + dash.fn_R(CONCAT('mg',s.SupplierId)) * 0.18
FROM core.Supplier s CROSS JOIN #N m
CROSS APPLY (SELECT 2 + CAST(dash.fn_R(CONCAT('du',s.SupplierId,m.n))*6 AS INT) AS Due, ROUND(POWER(dash.fn_R(CONCAT('sh',s.SupplierId)),2) * 1600000 * (0.8 + dash.fn_R(CONCAT('sv',s.SupplierId,m.n))*0.4), 2) AS Val) x
WHERE m.n <= 12;
INSERT core.PurchasePriceHistory(SupplierId,MonthStart,AvgLandedCost,ReferenceCost)
SELECT p.SupplierId, p.MonthStart, ROUND(450 * (1 + p.Ppv / NULLIF(p.PurchaseValue,0) * (12 - DATEDIFF(MONTH,p.MonthStart,@Today)) / 12.0 + (dash.fn_R(CONCAT('ph',p.SupplierId,p.MonthStart)) - .5) * .05), 2), 450
FROM core.SupplierPerformance p;
INSERT core.PurchaseOrder(PoId,PoNo,SupplierId,BranchId,PoDate,DueDate,Status)
SELECT n.n, CONCAT('PO-26-',1100 + n.n), s.SupplierId, NULL, x.PoDate, DATEADD(DAY, s.LeadDays, x.PoDate), 'Released'
FROM #N n CROSS APPLY (SELECT 1 + CAST(POWER(dash.fn_R(CONCAT('ps',n.n)),1.5)*49 AS INT) AS Sid, DATEADD(DAY,-CAST(dash.fn_R(CONCAT('pdt',n.n))*40 AS INT),@Today) AS PoDate) x
JOIN core.Supplier s ON s.SupplierId = CASE WHEN x.Sid > 49 THEN 49 ELSE x.Sid END WHERE n.n <= 42;
INSERT core.PurchaseOrderLine(PoId,LineNo,ItemId,OrderedQty,ReceivedQty,Rate)
SELECT po.PoId, t.n, i.ItemId, q.Q, CASE WHEN dash.fn_R(CONCAT('pr',po.PoId)) < .35 THEN FLOOR(q.Q * dash.fn_R(CONCAT('rq',po.PoId,t.n))*0.8) ELSE 0 END, i.CostRate
FROM core.PurchaseOrder po JOIN #N t ON t.n <= 3 + CAST(dash.fn_R(CONCAT('pl',po.PoId))*15 AS INT)
JOIN core.Item i ON i.ItemId = 1 + (po.PoId * 13 + t.n * 7) % (SELECT COUNT(*) FROM core.Item)
CROSS APPLY (SELECT 10 + CAST(dash.fn_R(CONCAT('oq',po.PoId,t.n))*80 AS INT) AS Q) q;
INSERT core.Grn(GrnId,GrnNo,PoId,SupplierId,GrnDate,Value,MatchStatus,IsPosted)
SELECT n.n, CONCAT('GRN-P',400 + n.n), po.PoId, po.SupplierId, DATEADD(DAY,-CAST(dash.fn_R(CONCAT('ga',n.n))*9 AS INT),@Today),
       (SELECT ROUND(SUM(OrderedQty*Rate)*0.6,2) FROM core.PurchaseOrderLine WHERE PoId = po.PoId),
       CASE WHEN dash.fn_R(CONCAT('gm',n.n)) < .6 THEN '3-way matched' WHEN dash.fn_R(CONCAT('gm',n.n)) < .82 THEN 'Qty variance' ELSE 'Price variance' END, 0
FROM #N n JOIN core.PurchaseOrder po ON po.PoId = n.n * 2 WHERE n.n <= 15;
INSERT core.PurchaseRequisition(PrNo,BranchId,DivisionId,PrDate,Lines,Value,RequestedBy,Status)
SELECT CONCAT('PR-26-',310 + n.n), 1 + n.n % 6, 1 + n.n % 5, DATEADD(DAY,-CAST(dash.fn_R(CONCAT('prd',n.n))*12 AS INT),@Today), 3 + CAST(dash.fn_R(CONCAT('prl',n.n))*20 AS INT),
       ROUND(40000 + dash.fn_R(CONCAT('prv',n.n))*420000,0), CHOOSE(1 + n.n % 3,'Roshan Jameer','Venkat Naidu','CLIQ AI · Reorder agent'),
       CHOOSE(1 + CAST(dash.fn_R(CONCAT('prs',n.n))*4 AS INT),'Draft','Submitted','Approved','Converted to PO')
FROM #N n WHERE n.n <= 14;
INSERT core.Budget(BranchId,MonthStart,NetSalesBudget,PurchaseBudget)
SELECT d.BranchId, DATEFROMPARTS(YEAR(d.BizDate),MONTH(d.BizDate),1), ROUND(SUM(d.GrossSales - d.ReturnsValue) * 1.12, 0), ROUND(SUM(d.Cogs) * 1.12, 0)
FROM core.SalesDaily d WHERE d.BizDate < DATEADD(YEAR,-1,DATEADD(MONTH,2,@Today)) AND d.BizDate >= DATEADD(YEAR,-1,DATEFROMPARTS(YEAR(@Today),MONTH(@Today),1))
GROUP BY d.BranchId, DATEFROMPARTS(YEAR(d.BizDate),MONTH(d.BizDate),1);
UPDATE core.Budget SET MonthStart = DATEADD(YEAR,1,MonthStart);

/* ---------- warehouse ---------- */
INSERT core.WmsTask(TaskNo,TaskType,Location,Lines,CreatedAt,DueAt,Status)
SELECT CONCAT(LEFT(UPPER(t.Typ),4),'-',1200 + t.Ord * 50 + n.n), t.Typ, CHOOSE(1 + n.n % 5,'A-12-03','B-04-11','C-02-07','D-09-01','E-01-02'), 4 + CAST(dash.fn_R(CONCAT('wl',t.Ord,n.n))*60 AS INT),
       DATEADD(MINUTE,-CAST(dash.fn_R(CONCAT('wc',t.Ord,n.n))*300 AS INT),SYSDATETIME()),
       DATEADD(MINUTE, CASE WHEN n.n <= t.Late THEN -15 - n.n * 5 ELSE 10 + n.n * 3 END, SYSDATETIME()), 'Open'
FROM (VALUES (1,'Putaway',42,6),(2,'Pick',118,9),(3,'Pack',64,3),(4,'Dispatch',37,2),(5,'Cycle count',12,1)) t(Ord,Typ,Cnt,Late) JOIN #N n ON n.n <= t.Cnt;
INSERT core.WarehouseZone(ZoneName,Bins,UsedBins)
SELECT z.Z, 120 + CAST(dash.fn_R(CONCAT('zb',z.i))*300 AS INT), 0 FROM (VALUES (1,'A – Fast movers'),(2,'B – Womens'),(3,'C – Kids'),(4,'D – Textiles bulk'),(5,'E – Accessories cage'),(6,'F – Returns / QC'),(7,'G – Overflow mezzanine')) z(i,Z);
UPDATE core.WarehouseZone SET UsedBins = CAST(Bins * CASE WHEN ZoneName LIKE 'G%' THEN .31 ELSE .62 + dash.fn_R(CONCAT('zu',ZoneName)) * .33 END AS INT);
INSERT core.Shipment(Awb,RefNo,Carrier,ShipDate,Boxes,WeightKg,Destination,Status,Eta,CostAmount)
SELECT CONCAT('AWB',900100 + n.n * 7), CASE WHEN n.n % 10 < 7 THEN CONCAT('WEB-26',7100 + n.n) ELSE CONCAT('TR-',2280 + n.n) END,
       CHOOSE(1 + n.n % 4,'Delhivery','Blue Dart','Shiprocket (multi)','Own fleet (B2B)'), DATEADD(DAY,-CAST(dash.fn_R(CONCAT('sd',n.n))*6 AS INT),@Today),
       1 + n.n % 4, ROUND(0.4 + dash.fn_R(CONCAT('kg',n.n))*9,1), CHOOSE(1 + n.n % 8,'Hyderabad','Warangal','Karimnagar','Khammam','Nalgonda','SITE 05','SITE 01','Suryapet'),
       CHOOSE(1 + CAST(dash.fn_R(CONCAT('ss',n.n))*8 AS INT),'In transit','In transit','Out for delivery','Delivered','Delivered','Delivered','Exception – address','Exception – delayed'),
       DATEADD(DAY, n.n % 3, @Today), CHOOSE(1 + n.n % 4, 62, 94, 58, 41)
FROM #N n WHERE n.n <= 300;

/* ---------- finance ---------- */
INSERT core.LedgerAccount(AccountId,GroupName,Name,Nature,OpeningBalance) VALUES
 (1,'Sales Accounts','Sales @ 5%','Income',0),(2,'Sales Accounts','Sales @ 12%','Income',0),(3,'Sales Accounts','Sales Returns','Income',0),
 (4,'Purchase Accounts','Purchase @ 5%','Expense',0),(5,'Purchase Accounts','Purchase @ 12%','Expense',0),(6,'Direct Expenses','Freight Inward','Expense',0),
 (7,'Indirect Expenses','Rent','Expense',0),(8,'Indirect Expenses','Electricity Charges','Expense',0),(9,'Indirect Expenses','Salaries & Wages','Expense',0),
 (10,'Indirect Expenses','Advertisement','Expense',0),(11,'Indirect Expenses','Interest on CC','Expense',0),(12,'Indirect Expenses','Depreciation','Expense',0),
 (13,'Indirect Expenses','Repairs & Maintenance','Expense',0),(14,'Bank Accounts','HDFC Bank CA - 5021','Asset',4825300),(15,'Bank Accounts','SBI Cash Credit - 3398','Liability',-9850000),
 (16,'Sundry Debtors','Sundry Debtors (Control)','Asset',0),(17,'Sundry Creditors','Sundry Creditors (Control)','Liability',0),(18,'Duties & Taxes','CGST Payable','Liability',0),
 (19,'Duties & Taxes','SGST Payable','Liability',0),(20,'Duties & Taxes','TDS Payable','Liability',-84200),(21,'Fixed Assets','Furniture & Fixtures','Asset',6240000),
 (22,'Fixed Assets','Computers & POS','Asset',1880000),(23,'Capital Account','Capital - Partners','Equity',-25000000),
 (31,'Cash-in-Hand','Cash - SITE 01','Asset',150000),(32,'Cash-in-Hand','Cash - SITE 02','Asset',120000),(33,'Cash-in-Hand','Cash - SITE 03','Asset',90000),
 (34,'Cash-in-Hand','Cash - SITE 04','Asset',70000),(35,'Cash-in-Hand','Cash - SITE 05','Asset',110000),(36,'Cash-in-Hand','Cash - SITE 06','Asset',60000);
/* daily sales journal per branch (FY to date) */
INSERT core.Voucher(VoucherType,VoucherNo,VoucherDate,AccountId,Debit,Credit,BranchId,Narration)
SELECT 'Sales Invoice', CONCAT('SV',d.BranchId,FORMAT(d.BizDate,'yyMMdd')), d.BizDate, a.Acc, a.Dr, a.Cr, d.BranchId, 'Daily POS sales'
FROM core.SalesDaily d CROSS APPLY (VALUES (30 + d.BranchId, ROUND((d.GrossSales - d.ReturnsValue) * .25,2), 0),(14, ROUND((d.GrossSales - d.ReturnsValue) * .75,2), 0),
  (1, 0, ROUND((d.GrossSales - d.ReturnsValue) * .62 / 1.05,2)),(2, 0, ROUND((d.GrossSales - d.ReturnsValue) * .38 / 1.12,2)),
  (18, 0, ROUND((d.GrossSales - d.ReturnsValue) * (.62*.05/1.05 + .38*.12/1.12) / 2,2)),(19, 0, ROUND((d.GrossSales - d.ReturnsValue) * (.62*.05/1.05 + .38*.12/1.12) / 2,2))) a(Acc,Dr,Cr)
WHERE d.BizDate >= @FyStart;
/* purchases weekly, expenses monthly */
INSERT core.Voucher(VoucherType,VoucherNo,VoucherDate,AccountId,Debit,Credit,BranchId,Narration)
SELECT 'Purchase Invoice', CONCAT('PI',FORMAT(w.Wk,'yyMMdd')), w.Wk, a.Acc, a.Dr, a.Cr, NULL, 'Weekly purchases'
FROM (SELECT DATEADD(DAY, -(DATEDIFF(DAY,'19000101',BizDate) % 7), BizDate) AS Wk, SUM(Amount) AS Amt FROM core.PurchaseDaily WHERE BizDate >= @FyStart GROUP BY DATEADD(DAY, -(DATEDIFF(DAY,'19000101',BizDate) % 7), BizDate)) w
CROSS APPLY (VALUES (4, ROUND(w.Amt*.64,2), 0),(5, ROUND(w.Amt*.36,2), 0),(17, 0, ROUND(w.Amt,2))) a(Acc,Dr,Cr);
INSERT core.Voucher(VoucherType,VoucherNo,VoucherDate,AccountId,Debit,Credit,BranchId,Narration)
SELECT 'Payment', CONCAT('PV',FORMAT(m.Ms,'yyMM'),e.Acc), EOMONTH(m.Ms), x.Acc, x.Dr, x.Cr, NULL, e.Nm
FROM (SELECT DATEFROMPARTS(YEAR(BizDate),MONTH(BizDate),1) AS Ms, SUM(GrossSales - ReturnsValue) AS Net FROM core.SalesDaily WHERE BizDate >= @FyStart AND BizDate < DATEFROMPARTS(YEAR(@Today),MONTH(@Today),1) GROUP BY DATEFROMPARTS(YEAR(BizDate),MONTH(BizDate),1)) m
CROSS JOIN (VALUES (7,'Rent',.058),(8,'Electricity',.014),(9,'Salaries',.079),(10,'Advertisement',.021),(11,'Interest',.012),(13,'Repairs',.004),(6,'Freight',.006)) e(Acc,Nm,Pct)
CROSS APPLY (VALUES (e.Acc, ROUND(m.Net*e.Pct,2), 0),(14, 0, ROUND(m.Net*e.Pct,2))) x(Acc,Dr,Cr);
INSERT core.Voucher(VoucherType,VoucherNo,VoucherDate,AccountId,Debit,Credit,BranchId,Narration)
SELECT 'Journal', CONCAT('JV',FORMAT(m.Ms,'yyMM')), EOMONTH(m.Ms), x.Acc, x.Dr, x.Cr, NULL, 'Depreciation'
FROM (SELECT DISTINCT DATEFROMPARTS(YEAR(BizDate),MONTH(BizDate),1) AS Ms FROM core.SalesDaily WHERE BizDate >= @FyStart AND BizDate < DATEFROMPARTS(YEAR(@Today),MONTH(@Today),1)) m
CROSS APPLY (VALUES (12, 135000, 0),(21, 0, 100000),(22, 0, 35000)) x(Acc,Dr,Cr);
/* customer & supplier sub-ledgers with target closing balances */
IF OBJECT_ID('tempdb..#Tgt') IS NOT NULL DROP TABLE #Tgt;
SELECT * INTO #Tgt FROM (VALUES ('C',1,11.8),('C',3,162541.28),('C',4,438592.88),('C',5,69508.04),('C',6,618545.19),('C',7,2186.8),('C',8,340.2),('C',9,68018.08),('C',11,-361.9),('C',13,193.92),
 ('C',14,171308.72),('C',15,121346.66),('C',16,391881.39),('C',17,289915.74),('C',18,336635.05),('C',19,62143.19),('C',20,131852.13),('C',21,100.22),('C',22,258538.08),('C',23,89335),
 ('C',24,29164),('C',25,80761.14),('C',26,2184.4),
 ('S',1,-934964.38),('S',2,-1083.25),('S',3,-18375),('S',4,-124135),('S',5,-67587),('S',6,-37213),('S',8,-59428.05),('S',9,-65520),('S',10,-161264),('S',11,-20751),('S',14,-31017),
 ('S',15,-122490),('S',17,-27240),('S',19,-28438),('S',20,-33173),('S',21,-300000),('S',22,-39298.2),('S',23,-93191),('S',24,-63115.99),('S',29,-74503.8),('S',31,-41395),('S',32,-151593),
 ('S',33,-200000),('S',34,-60781.82),('S',36,-101000),('S',37,-305574),('S',42,-194452),('S',43,-77653),('S',44,-89356),('S',45,-53346),('S',47,-38742),('S',48,-28844),('S',49,-185346)) v(PartyType,PartyId,Target);
IF OBJECT_ID('tempdb..#Inv') IS NOT NULL DROP TABLE #Inv;
SELECT t.PartyType, t.PartyId, n.n AS Seq,
       DATEADD(DAY, -CAST(20 + n.n * (360.0 / (6 + t.PartyId % 14)) * (0.6 + dash.fn_R(CONCAT('id',t.PartyType,t.PartyId,n.n))*0.8) AS INT), @Today) AS Dt,
       ROUND((ABS(t.Target) / 4 + 30000) * (0.4 + dash.fn_R(CONCAT('ia',t.PartyType,t.PartyId,n.n)) * 1.2), 2) AS Amt
INTO #Inv FROM #Tgt t JOIN #N n ON n.n <= 6 + t.PartyId % 14;
INSERT core.PartyTxn(PartyType,PartyId,TxnDate,DueDate,DocType,DocNo,BranchId,Gross,Discount,Gst,Debit,Credit)
SELECT i.PartyType, i.PartyId, i.Dt, DATEADD(DAY,30,i.Dt), CASE WHEN i.PartyType='C' THEN 'Sales Invoice' ELSE 'Purchase Invoice' END,
       CONCAT(CASE WHEN i.PartyType='C' THEN 'SI101I' ELSE 'PI10' END, 1000 + i.PartyId * 40 + i.Seq), 1 + (i.PartyId + i.Seq) % 6,
       ROUND(i.Amt / 1.05, 2), 0, ROUND(i.Amt - i.Amt / 1.05, 2),
       CASE WHEN i.PartyType = 'C' THEN i.Amt ELSE 0 END, CASE WHEN i.PartyType = 'S' THEN i.Amt ELSE 0 END
FROM #Inv i;
INSERT core.PartyTxn(PartyType,PartyId,TxnDate,DueDate,DocType,DocNo,BranchId,Debit,Credit)
SELECT t.PartyType, t.PartyId, DATEADD(DAY,-CAST(5 + dash.fn_R(CONCAT('rd',t.PartyType,t.PartyId,r.n))*300 AS INT),@Today), NULL,
       CASE WHEN t.PartyType='C' THEN 'Receipt' ELSE 'Payment' END, CONCAT(CASE WHEN t.PartyType='C' THEN 'RV1010' ELSE 'PV1010' END, 300 + t.PartyId * 10 + r.n), NULL,
       CASE WHEN t.PartyType='S' THEN ROUND((x.Tot + t.Target) / 3, 2) ELSE 0 END,
       CASE WHEN t.PartyType='C' THEN ROUND((x.Tot - t.Target) / 3, 2) ELSE 0 END
FROM #Tgt t CROSS APPLY (SELECT SUM(Amt) AS Tot FROM #Inv i WHERE i.PartyType = t.PartyType AND i.PartyId = t.PartyId) x
JOIN #N r ON r.n <= 3;
/* last invoice date for large idle dealers pushed back (receivable-risk story) */
UPDATE core.PartyTxn SET TxnDate = DATEADD(DAY,-70,TxnDate) WHERE PartyType = 'C' AND PartyId IN (4,6,16) ;
INSERT core.BankStatementLine(BankAccountId,TxnDate,Description,Amount,MatchStatus,MatchConfidence,VoucherNo)
SELECT 14, DATEADD(DAY,-CAST(dash.fn_R(CONCAT('bd',n.n))*20 AS INT),@Today),
       CHOOSE(1 + n.n % 6, CONCAT('NEFT-',UPPER((SELECT Name FROM core.Supplier WHERE SupplierId = 1 + n.n % 49))),'UPI SETTLEMENT RAZORPAY','POS SETTLEMENT HDFC',CONCAT('CHQ DEP ',420000+n.n),'BANK CHARGES',
              CONCAT('IMPS-',UPPER((SELECT Name FROM core.Customer WHERE CustomerId = 1 + n.n % 26)))),
       ROUND((2000 + POWER(dash.fn_R(CONCAT('ba',n.n)),2)*380000) * CASE WHEN n.n % 2 = 0 THEN -1 ELSE 1 END, 2),
       CASE WHEN dash.fn_R(CONCAT('bm',n.n)) < .58 THEN 'Matched' WHEN dash.fn_R(CONCAT('bm',n.n)) < .78 THEN 'Suggested' ELSE 'Unmatched' END,
       62 + CAST(dash.fn_R(CONCAT('bc',n.n))*36 AS INT), CASE WHEN dash.fn_R(CONCAT('bm',n.n)) < .78 THEN CONCAT('RV1010',4000+n.n) END
FROM #N n WHERE n.n <= 40;
INSERT core.CloseChecklist(PeriodMonth,Item,Metric,Status) VALUES
 (DATEADD(MONTH,-1,DATEFROMPARTS(YEAR(@Today),MONTH(@Today),1)),'Unposted vouchers',17,'warn'),(DATEADD(MONTH,-1,DATEFROMPARTS(YEAR(@Today),MONTH(@Today),1)),'Suspense balance',120400,'crit'),
 (DATEADD(MONTH,-1,DATEFROMPARTS(YEAR(@Today),MONTH(@Today),1)),'Unreconciled accounts',3,'warn'),(DATEADD(MONTH,-1,DATEFROMPARTS(YEAR(@Today),MONTH(@Today),1)),'Pending provisions',4,'warn'),
 (DATEADD(MONTH,-1,DATEFROMPARTS(YEAR(@Today),MONTH(@Today),1)),'Fixed asset depreciation run',1,'ok');

/* ---------- tax ---------- */
INSERT core.GstReturn(PeriodMonth,Gstr1FiledOn,Gstr3bFiledOn,TaxPaid,IsLate)
SELECT DATEADD(MONTH,-m.n,DATEFROMPARTS(YEAR(@Today),MONTH(@Today),1)),
       DATEADD(DAY,9 + m.n % 2,DATEADD(MONTH,-m.n+1,DATEFROMPARTS(YEAR(@Today),MONTH(@Today),1))),
       DATEADD(DAY,17 + CASE WHEN m.n = 4 THEN 5 ELSE m.n % 3 END,DATEADD(MONTH,-m.n+1,DATEFROMPARTS(YEAR(@Today),MONTH(@Today),1))),
       (SELECT ROUND(SUM(GrossSales - ReturnsValue) * 0.052,0) FROM core.SalesDaily WHERE BizDate >= DATEADD(MONTH,-m.n,DATEFROMPARTS(YEAR(@Today),MONTH(@Today),1)) AND BizDate < DATEADD(MONTH,-m.n+1,DATEFROMPARTS(YEAR(@Today),MONTH(@Today),1))),
       CASE WHEN m.n = 4 THEN 1 ELSE 0 END
FROM #N m WHERE m.n <= 6;
INSERT core.EInvoice(InvoiceNo,InvoiceDate,CustomerId,Value,Irn,AckNo,Status,ErrorText)
SELECT CONCAT('SV1010',5200+n.n), DATEADD(DAY,-CAST(dash.fn_R(CONCAT('ed',n.n))*10 AS INT),@Today), CHOOSE(1 + n.n % 8,1,3,4,5,6,9,14,16), ROUND(20000 + dash.fn_R(CONCAT('ev',n.n))*300000,0),
       CASE WHEN n.n > 7 THEN CONVERT(NVARCHAR(64), HASHBYTES('SHA2_256',CONCAT('irn',n.n)), 2) END, CASE WHEN n.n > 7 THEN CONCAT('1123',100000+n.n) END,
       CASE WHEN n.n <= 7 THEN 'Failed' WHEN n.n <= 10 THEN 'Cancelled' ELSE 'Generated' END,
       CASE WHEN n.n <= 7 THEN CHOOSE(1 + n.n % 4,'2150: Duplicate IRN','2172: GSTIN inactive','3028: HSN invalid','IRP timeout') END
FROM #N n WHERE n.n <= 60;
INSERT core.EWayBill(EwbNo,DocNo,VehicleNo,DistanceKm,ValidUntil)
SELECT CONCAT(3410000000 + n.n * 97), CASE WHEN n.n % 3 = 0 THEN CONCAT('SV1010',5200+n.n) ELSE CONCAT('TR-',2280+n.n) END, CONCAT('TS0',7 + n.n % 3,'UB',1000 + n.n*13),
       20 + CAST(dash.fn_R(CONCAT('ek',n.n))*480 AS INT), DATEADD(HOUR, CASE WHEN n.n <= 5 THEN 2 + n.n * 3 ELSE 24 + CAST(dash.fn_R(CONCAT('eh',n.n))*72 AS INT) END, SYSDATETIME())
FROM #N n WHERE n.n <= 30;
INSERT core.ItcRecon(SupplierId,PeriodMonth,ItcBooks,Itc2B,Note)
SELECT s.SupplierId, DATEADD(MONTH,-1,DATEFROMPARTS(YEAR(@Today),MONTH(@Today),1)), x.B,
       CASE WHEN s.SupplierId <= 2 THEN 0 WHEN s.SupplierId <= 6 THEN ROUND(x.B * (0.7 + dash.fn_R(CONCAT('i2',s.SupplierId))*0.2),0) ELSE x.B END,
       CASE WHEN s.SupplierId <= 2 THEN 'Supplier has not filed GSTR-1' END
FROM core.Supplier s CROSS APPLY (SELECT ROUND(20000 + dash.fn_R(CONCAT('ib',s.SupplierId))*200000,0) AS B) x WHERE s.SupplierId <= 18;
INSERT core.ComplianceCalendar(Obligation,Jurisdiction,DueDate,Owner,Status)
SELECT o.Ob, o.Jur, DATEFROMPARTS(YEAR(DATEADD(MONTH,CASE WHEN DAY(@Today) > o.Dd THEN 1 ELSE 0 END,@Today)),MONTH(DATEADD(MONTH,CASE WHEN DAY(@Today) > o.Dd THEN 1 ELSE 0 END,@Today)),o.Dd), 'Prasad Murthy', 'Planned'
FROM (VALUES ('TDS deposit','Income-tax (CBDT)',7),('Professional Tax','Telangana PT',10),('GSTR-1','GST – Telangana',11),('PF / ESI','EPFO / ESIC',15),('GSTR-3B','GST – Telangana',20),('TDS return (quarterly)','Income-tax (CBDT)',28)) o(Ob,Jur,Dd);

/* ---------- workforce ---------- */
INSERT core.Attendance(EmployeeId,WorkDate,Status,InTime,OutTime,LateMinutes)
SELECT e.EmployeeId, d.Dt,
       CASE WHEN DATEDIFF(DAY,'19000107',d.Dt) % 7 = 2 AND e.EmployeeId % 3 = 0 THEN 'W'
            WHEN dash.fn_R(CONCAT('ab',e.EmployeeId,d.Dt)) < CASE WHEN dash.fn_R(CONCAT('fl',e.EmployeeId)) < .14 THEN .16 ELSE .03 END THEN 'A'
            WHEN x.Late > 10 THEN 'L' ELSE 'P' END,
       CASE WHEN NOT (DATEDIFF(DAY,'19000107',d.Dt) % 7 = 2 AND e.EmployeeId % 3 = 0) THEN DATEADD(MINUTE, x.Late, CAST(CASE e.ShiftCode WHEN 'Morning' THEN '09:00' WHEN 'Evening' THEN '13:00' ELSE '10:00' END AS TIME(0))) END,
       CASE WHEN d.Dt < @Today AND NOT (DATEDIFF(DAY,'19000107',d.Dt) % 7 = 2 AND e.EmployeeId % 3 = 0) AND dash.fn_R(CONCAT('mo',e.EmployeeId,d.Dt)) > .01
            THEN DATEADD(MINUTE, x.Late + 540 + CAST(dash.fn_R(CONCAT('ot',e.EmployeeId,d.Dt))*70 - 20 AS INT), CAST(CASE e.ShiftCode WHEN 'Morning' THEN '09:00' WHEN 'Evening' THEN '13:00' ELSE '10:00' END AS TIME(0))) END,
       CASE WHEN x.Late > 0 THEN x.Late ELSE 0 END
FROM core.Employee e JOIN #Days d ON d.DaysAgo < 60
CROSS APPLY (SELECT CASE WHEN dash.fn_R(CONCAT('lt',e.EmployeeId,d.Dt)) < CASE WHEN dash.fn_R(CONCAT('fl',e.EmployeeId)) < .14 THEN .42 ELSE .08 END
                         THEN 10 + CAST(dash.fn_R(CONCAT('lm',e.EmployeeId,d.Dt))*45 AS INT) ELSE CAST(dash.fn_R(CONCAT('lm',e.EmployeeId,d.Dt))*14 AS INT) - 12 END AS Late) x
WHERE e.IsActive = 1;
UPDATE core.Attendance SET InTime = NULL, OutTime = NULL, LateMinutes = 0 WHERE Status IN ('A','W');
INSERT core.PayrollLine(EmployeeId,PayMonth,Salary,Overtime,Incentive,Pf,Esi,Pt,Lop)
SELECT e.EmployeeId, DATEADD(MONTH,-m.n,DATEFROMPARTS(YEAR(@Today),MONTH(@Today),1)), e.MonthlySalary,
       ROUND(dash.fn_R(CONCAT('po',e.EmployeeId,m.n)) * e.MonthlySalary * .08,0),
       CASE WHEN e.Department IN ('Sales','Billing') THEN ROUND(e.MonthlySalary * dash.fn_R(CONCAT('pi',e.EmployeeId,m.n)) * .12,0) ELSE 0 END,
       ROUND(CASE WHEN e.MonthlySalary > 15000 THEN 15000 ELSE e.MonthlySalary END * .12,0), CASE WHEN e.MonthlySalary <= 21000 THEN ROUND(e.MonthlySalary * .0075,0) ELSE 0 END, 200,
       CASE WHEN dash.fn_R(CONCAT('pl',e.EmployeeId,m.n)) < .2 THEN ROUND(e.MonthlySalary / 30.0 * (1 + m.n % 2),0) ELSE 0 END
FROM core.Employee e JOIN #N m ON m.n <= 6;
INSERT core.PayrollRun(PayMonth,Status,ChecksPassed,ChecksTotal) VALUES (DATEADD(MONTH,-1,DATEFROMPARTS(YEAR(@Today),MONTH(@Today),1)),'Attendance lock pending',9,11);
INSERT core.Roster(EmployeeId,WorkDate,ShiftCode)
SELECT e.EmployeeId, DATEADD(DAY,n.n,@Today), CASE WHEN dash.fn_R(CONCAT('ro',e.EmployeeId,n.n)) < .12 THEN 'Off' WHEN e.ShiftCode = 'Evening' OR dash.fn_R(CONCAT('ro',e.EmployeeId,n.n)) > .75 THEN 'E'
                                              WHEN e.ShiftCode = 'Morning' THEN 'M' ELSE 'G' END
FROM core.Employee e JOIN #N n ON n.n <= 7 WHERE e.BranchId IS NOT NULL AND e.IsActive = 1;
INSERT core.EmployeeSales(EmployeeId,MonthStart,Sales,Bills,AddOnBills)
SELECT e.EmployeeId, DATEFROMPARTS(YEAR(@Today),MONTH(@Today),1), ROUND(x.Hrs * (700 + dash.fn_R(CONCAT('es',e.EmployeeId))*800),0),
       CAST(x.Hrs * (700 + dash.fn_R(CONCAT('es',e.EmployeeId))*800) / 1100 AS INT), CAST(x.Hrs * (700 + dash.fn_R(CONCAT('es',e.EmployeeId))*800) / 1100 * (.15 + dash.fn_R(CONCAT('ea',e.EmployeeId))*.2) AS INT)
FROM core.Employee e CROSS APPLY (SELECT 9.0 * (SELECT COUNT(*) FROM core.Attendance a WHERE a.EmployeeId = e.EmployeeId AND a.Status IN ('P','L') AND a.WorkDate >= DATEADD(DAY,-30,@Today)) AS Hrs) x
WHERE e.Department IN ('Sales','Billing') AND e.IsActive = 1;

/* ---------- customers: RFM (synthetic history), cohorts, loyalty, consent ---------- */
INSERT core.CustomerRfm(CustomerId,LastPurchaseDate,Visits12m,Value12m,ChurnScore,Segment)
SELECT c.CustomerId, DATEADD(DAY,-x.Rec,@Today), x.Freq, ROUND(x.Freq * CASE WHEN c.CustomerType='Member' THEN 900 + dash.fn_R(CONCAT('vv',c.CustomerId))*1700 ELSE 15000 + dash.fn_R(CONCAT('vv',c.CustomerId))*75000 END,0), y.Churn,
       CASE WHEN y.Churn > .85 AND x.Freq >= 9 THEN 'At Risk (high value)' WHEN y.Churn > .75 THEN 'Hibernating' WHEN x.Rec <= 30 AND x.Freq >= 10 THEN 'Champions'
            WHEN x.Rec <= 60 AND x.Freq >= 6 THEN 'Loyal' WHEN x.Rec <= 45 AND x.Freq <= 3 THEN 'New / Promising' ELSE 'Need Attention' END
FROM core.Customer c
CROSS APPLY (SELECT CAST(CASE WHEN c.CustomerType='Member' THEN POWER(dash.fn_R(CONCAT('rc',c.CustomerId)),3.2)*300 ELSE dash.fn_R(CONCAT('rc',c.CustomerId))*140 END AS INT) AS Rec,
                    CASE WHEN c.CustomerType='Member' THEN 1 + CAST(dash.fn_R(CONCAT('fq',c.CustomerId))*22 AS INT) ELSE 4 + CAST(dash.fn_R(CONCAT('fq',c.CustomerId))*26 AS INT) END AS Freq) x
CROSS APPLY (SELECT CASE WHEN x.Rec / ((365.0 / x.Freq) * 3.2) > 1 THEN 1.0 ELSE x.Rec / ((365.0 / x.Freq) * 3.2) END AS Churn) y;
INSERT core.CohortRetention(CohortMonth,MonthNo,CohortSize,RetainedPct)
SELECT DATEADD(MONTH,-(12-k.n),DATEFROMPARTS(YEAR(@Today),MONTH(@Today),1)), j.n - 1, 1100 + CAST(dash.fn_R(CONCAT('cz',k.n))*700 AS INT),
       CASE WHEN j.n = 1 THEN 100 ELSE ROUND(100 * (0.36 + dash.fn_R(CONCAT('c1',k.n))*0.08) * POWER(0.82 + dash.fn_R(CONCAT('c2',k.n))*0.08, j.n - 2),1) END
FROM #N k JOIN #N j ON j.n <= 7 AND j.n - 1 <= 12 - k.n WHERE k.n <= 12;
INSERT core.LoyaltyLedger(CustomerId,EntryDate,EntryType,Points,RefNo)
SELECT 27 + CAST(dash.fn_R(CONCAT('lc',n.n)) * (@CustN-27) AS INT), DATEADD(DAY,-CAST(dash.fn_R(CONCAT('ld',n.n))*30 AS INT),@Today), t.Typ,
       CASE WHEN t.Typ IN ('Earn','Adjust') THEN 1 ELSE -1 END * (20 + CAST(dash.fn_R(CONCAT('lp',n.n))*400 AS INT)),
       CASE WHEN t.Typ IN ('Earn','Redeem') THEN CONCAT('SI',48000 + n.n) WHEN t.Typ = 'Expire' THEN 'Batch expiry' ELSE CONCAT('CS-',5200 + n.n) END
FROM #N n CROSS APPLY (SELECT CHOOSE(1 + CAST(dash.fn_R(CONCAT('lt',n.n))*6 AS INT),'Earn','Earn','Earn','Redeem','Expire','Adjust') AS Typ) t WHERE n.n <= 400;
INSERT core.ConsentEvent(CustomerId,Channel,EventType,Source,EventAt)
SELECT 27 + CAST(dash.fn_R(CONCAT('kc',n.n)) * (@CustN-27) AS INT), CHOOSE(1 + n.n % 3,'SMS','WhatsApp','Email'),
       CHOOSE(1 + CAST(dash.fn_R(CONCAT('ke',n.n))*5 AS INT),'Opt-in','Opt-in','Opt-out','DND registry match','Re-consent'),
       CHOOSE(1 + n.n % 5,'POS bill','Web signup','WhatsApp reply STOP','TRAI DND sync','Store tablet'), DATEADD(MINUTE,-CAST(dash.fn_R(CONCAT('kt',n.n))*43200 AS INT),SYSDATETIME())
FROM #N n WHERE n.n <= 120;

/* ---------- pricing & marketing ---------- */
INSERT core.Promotion(Name,PromoType,DivisionId,DiscountPct,StartDate,EndDate,Status,BaselineSales,ActualSales,PromoCost,MarginPct,Redemptions)
SELECT p.Nm, p.Typ, p.Div, p.Disc, DATEADD(DAY,p.F,@Today), DATEADD(DAY,p.T,@Today), CASE WHEN p.T >= 0 THEN 'Live' ELSE 'Ended' END, x.Base, ROUND(x.Base*(1+p.Lift),0),
       ROUND(x.Base*p.Lift*.22 + x.Base*.04,0), p.Mg*.42, CAST(x.Base*(1+p.Lift)/1150 AS INT)
FROM (VALUES ('Diwali Dhamaka – upto 40%','Discount',1,40,-20,6,.34,.62),('Buy 2 Get 1 – Kids','Bundle',3,33,-12,8,.22,.71),('Flat Rs.500 on Rs.2,999','Threshold',NULL,17,-25,-3,.12,.55),
 ('Member Double Points','Loyalty',NULL,5,-9,10,.09,.88),('Festive Saree Week','Category',1,20,-16,-9,.27,.60),('Clearance 50% (aged stock)','Markdown',NULL,50,-40,20,.41,.18)) p(Nm,Typ,Div,Disc,F,T,Lift,Mg)
CROSS APPLY (SELECT ROUND((9 + dash.fn_R(CONCAT('pb',p.Nm))*31)*100000,0) AS Base) x;
INSERT core.Campaign(Name,Channel,Audience,StartDate,Status,Spend,Reach,Clicks,Conversions,Revenue,NewCustomers,IsRetailMedia) VALUES
 ('Diwali win-back SMS','SMS','At-risk members (opted-in)',DATEADD(DAY,-12,@Today),'Completed',18500,42000,3600,1210,1640000,410,0),
 ('WhatsApp festive catalogue','WhatsApp','Active members',DATEADD(DAY,-9,@Today),'Live',26000,31000,5200,980,1420000,260,0),
 ('Meta lookalike – Kids','Meta Ads','Lookalike 1% Hyderabad',DATEADD(DAY,-20,@Today),'Live',85000,410000,12400,640,980000,520,0),
 ('Google Search – Sarees','Google Ads','Search intent',DATEADD(DAY,-25,@Today),'Live',62000,96000,7100,530,1110000,340,0),
 ('Email newsletter – Oct','Email','All email-consented',DATEADD(DAY,-30,@Today),'Completed',4000,12800,900,110,160000,30,0),
 ('In-store screens (Aromatica)','Retail Media','Store visitors',DATEADD(DAY,-30,@Today),'Live',48000,58000,0,420,0,0,1);
INSERT core.SmsGateway(Name,CompanyName,Url,MessageAttr,UserAttr,UserValue,PasswordAttr,PasswordValue,SenderAttr,SenderValue,MobileAttr,CountryCodeAttr,CountryCodeValue,ApiAttr,ApiValue,PrefixCountryCode,Balance) VALUES
 ('MSG91 Transactional','Myaccounts Online Services','https://api.msg91.com/api/sendhttp.php','message','authkey','YOUR_AUTH_KEY',NULL,NULL,'sender','MYACNT','mobiles','country','91','route','4',0,48210),
 ('Textlocal Promo','Myaccounts Online Services','https://api.textlocal.in/send/','message','apikey','YOUR_API_KEY',NULL,NULL,'sender','MSDFSN','numbers',NULL,NULL,NULL,NULL,1,12650);
INSERT core.MailConfig(FromAddress,Host,Port,UserName,IsDefault) VALUES ('support@myaccounts.in','smtp.gmail.com',587,'support@myaccounts.in',1),('offers@msdfashions.in','smtp.office365.com',587,'offers@msdfashions.in',0);
INSERT core.MessageTemplate(Name,Channel,ScreenName,Body) VALUES
 ('Bill Thank You','SMS','Sales Invoice','Dear {v1}, thank you for shopping at {v2}. Bill No {v3} for Rs.{v4}. Earned {v5} points. -MSD'),
 ('Payment Reminder','SMS','Customer Accounts','Dear {v1}, an amount of Rs.{v2} is outstanding against your account as on {v3}. Kindly arrange payment. -MSD Fashions'),
 ('Birthday Wish','SMS','Address Book','Happy Birthday {v1}! Enjoy flat 15% off on your next visit to {v2}, valid 7 days. -MSD'),
 ('Festive Offer','SMS','Campaign','{v1}, Diwali Dhamaka at {v2}! Upto 40% off on Womens & Kids. Valid till {v3}. -MSD'),
 ('Supplier PO Mail','Mail','Purchase Order','Dear {v1},\nPlease find attached PO {v2} dated {v3} for Rs.{v4}.\nRegards, Purchase Team'),
 ('Statement of Account','Mail','Customer Accounts','Dear {v1},\nAttached is your statement of account up to {v2}. Closing balance Rs.{v3}.\nRegards, Accounts');
INSERT core.SmsLog(Mobile,RecipientName,SentAt,GatewayName,TemplateName,Status,Responded)
SELECT c.Mobile, c.Name, DATEADD(MINUTE, x.Hr * 60 + n.n % 60, CAST(DATEADD(DAY,-CAST(dash.fn_R(CONCAT('sl',n.n))*30 AS INT),@Today) AS DATETIME2)),
       CASE WHEN n.n % 5 = 0 THEN 'Textlocal Promo' ELSE 'MSG91 Transactional' END, CHOOSE(1 + n.n % 4,'Bill Thank You','Payment Reminder','Birthday Wish','Festive Offer'),
       CASE WHEN dash.fn_R(CONCAT('ss',n.n)) < .86 THEN 'Delivered' WHEN dash.fn_R(CONCAT('ss',n.n)) < .93 THEN 'Failed' WHEN dash.fn_R(CONCAT('ss',n.n)) < .97 THEN 'DND' ELSE 'Pending' END,
       CASE WHEN dash.fn_R(CONCAT('sr',n.n)) < CASE WHEN x.Hr BETWEEN 18 AND 20 THEN .17 ELSE .07 END THEN 1 ELSE 0 END
FROM #N n JOIN core.Customer c ON c.CustomerId = 1 + n.n % @CustN CROSS APPLY (SELECT 8 + CAST(dash.fn_R(CONCAT('sh',n.n))*13 AS INT) AS Hr) x WHERE n.n <= 420;
INSERT core.AddressBook(AddressType,SourceType,Title,FirstName,LastName,Company,JobTitle,Email,OfficePhone,Mobile,City,State,Country,DateOfBirth)
SELECT 'Customer', CASE WHEN c.CustomerType='Member' THEN 'Loyalty' ELSE 'Ledger' END, CASE WHEN c.CustomerType='Member' THEN 'Mr' ELSE 'M/s' END,
       LEFT(c.Name, CHARINDEX(' ', c.Name + ' ') - 1), LTRIM(SUBSTRING(c.Name, CHARINDEX(' ', c.Name + ' '), 100)), CASE WHEN c.CustomerType <> 'Member' THEN c.Name END,
       CASE WHEN c.CustomerType <> 'Member' THEN 'Proprietor' END, c.Email, NULL, c.Mobile, c.Location, 'Telangana', 'India', DATEADD(DAY,-7000 - c.CustomerId*13,@Today)
FROM core.Customer c WHERE c.CustomerId <= 80;
INSERT core.AddressBook(AddressType,SourceType,Title,FirstName,LastName,Company,JobTitle,Email,OfficePhone,Mobile,City,State,Country)
SELECT 'Supplier','Ledger','M/s', LEFT(s.Name, CHARINDEX(' ', s.Name + ' ') - 1), LTRIM(SUBSTRING(s.Name, CHARINDEX(' ', s.Name + ' '), 100)), s.Name, 'Sales Head', s.Email, NULL, s.Mobile, s.City, NULL, 'India'
FROM core.Supplier s WHERE s.SupplierId <= 30;

/* ---------- service, risk, ESG ---------- */
INSERT core.ServiceCase(CaseId,CaseNo,CaseType,Reason,BranchId,Channel,OpenedAt,SlaHours,Status,ResolvedAt,FirstContactResolved,Csat,Value,CustomerId)
SELECT n.n, CONCAT('CS-',5200+n.n), t.Typ,
       CASE WHEN t.Typ = 'Complaint' THEN CHOOSE(1 + n.n % 4,'Staff behaviour','Billing error','Long queue','Product quality')
            ELSE CHOOSE(1 + CAST(dash.fn_R(CONCAT('cr',n.n))*7 AS INT),'Size issue','Size issue','Defect / damage','Colour mismatch','Changed mind','Damaged in transit','Wrong item delivered') END,
       1 + n.n % 6, CHOOSE(1 + n.n % 5,'Store','Store','Phone','WhatsApp','Web'), x.Opened,
       CASE t.Typ WHEN 'Refund' THEN 48 WHEN 'Complaint' THEN 24 ELSE 72 END, s.St,
       CASE WHEN s.St = 'Resolved' THEN DATEADD(HOUR, 4 + CAST(dash.fn_R(CONCAT('rh',n.n))*60 AS INT), x.Opened) END,
       CASE WHEN dash.fn_R(CONCAT('fc',n.n)) < .71 THEN 1 ELSE 0 END, CASE WHEN s.St = 'Resolved' THEN 3 + CAST(dash.fn_R(CONCAT('cs',n.n))*2.2 AS INT) END,
       CASE WHEN t.Typ IN ('Refund','Return') THEN ROUND(400 + dash.fn_R(CONCAT('cv',n.n))*3800,0) ELSE 0 END, 27 + n.n
FROM #N n CROSS APPLY (SELECT CHOOSE(1 + CAST(dash.fn_R(CONCAT('ct',n.n))*7 AS INT),'Return','Return','Exchange','Refund','Complaint','Alteration','Query') AS Typ) t
CROSS APPLY (SELECT DATEADD(MINUTE,-CAST(dash.fn_R(CONCAT('co',n.n))*43200 AS INT),SYSDATETIME()) AS Opened) x
CROSS APPLY (SELECT CASE WHEN dash.fn_R(CONCAT('cst',n.n)) < .62 THEN 'Resolved' WHEN dash.fn_R(CONCAT('cst2',n.n)) < .5 THEN 'In progress' ELSE 'Open' END AS St) s
WHERE n.n <= 96;
INSERT core.RiskEvent(EventType,Subject,Severity,EventDate,Exposure,EvidenceJson,ModuleKey,Status) VALUES
 ('Void spike','Counter C3 · SITE 02','crit',@Today,18200,'["Voids today far above 7-day average","Manager overrides concentrated on same terminal","Refunds without original bill reference"]','m04','Open'),
 ('After-hours login','user stores@msdfashions.in','warn',DATEADD(DAY,-1,@Today),0,'["Login at 02:14 AM from new device","Exported stock ledger (1,842 rows)","No MFA challenge on legacy client"]','m17','Open'),
 ('Large stock adjustment','SITE 03 · Kids','warn',DATEADD(DAY,-2,@Today),38200,'["Negative adjustment 46 pcs pending approval","Same SKU adjusted twice in 30 days"]','m09','Open'),
 ('Discount override > 20%','SITE 02 · manual discount','warn',@Today,12400,'["25% manual discount above 15% policy","Customer not a member"]','m06','Open'),
 ('Failed login burst','counter1.site05','info',DATEADD(DAY,-3,@Today),0,'["11 failed attempts in 4 minutes","Account auto-locked; reset by branch manager"]','m17','Closed'),
 ('Privilege grant','Role Accounts -> finance.payment.approve','info',DATEADD(DAY,-4,@Today),0,'["Granted by md@msdfashions.in","Maker-checker conflict with payment creation"]','m17','Open'),
 ('POS price change','SITE 06 · 3 SKUs','warn',DATEADD(DAY,-1,@Today),4600,'["MRP edited at POS (not via price list)","Below cost on 1 SKU"]','m06','Open');
INSERT core.Incident(IncidentNo,Title,Status,OpenedOn,TimelineJson) VALUES
 ('INC-311','POS outage – SITE 03','Resolved',DATEADD(DAY,-20,@Today),NULL),
 ('INC-318','Footfall sensor offline – SITE 03','Open',@Today,'[["15:10","Sensor heartbeat lost – SITE 03"],["15:25","Auto-alert SENSOR_STALE raised"],["15:40","Conversion KPI excludes SITE 03 (null, not zero)"],["16:05","Vendor ticket raised"]]'),
 ('INC-319','E-invoice IRP timeouts','Monitoring',DATEADD(DAY,-1,@Today),NULL);
INSERT core.RiskRegister(RiskId,Title,Area,Likelihood,Impact,Control,Owner,Status) VALUES
 ('RSK-101','Cash handling loss at counters','Store ops','Medium','High','Daily cash declaration + CCTV review','Roshan Jameer','Open'),
 ('RSK-102','Supplier concentration','Procurement','Medium','Medium','Dual-source A-class styles','Kiran Goud','Open'),
 ('RSK-103','GST ITC loss from non-filing suppliers','Tax','High','Medium','Monthly 2B recon, hold payment','Prasad Murthy','Mitigating'),
 ('RSK-104','Festive stock-outs','Inventory','High','High','AI reorder + transfers','Venkat Naidu','Mitigating'),
 ('RSK-105','Privileged access misuse','Security','Low','High','Quarterly access review, MFA','IT Admin','Open'),
 ('RSK-106','POS outage at peak','Technology','Low','High','Offline billing mode, 4G backup','IT Admin','Closed'),
 ('RSK-107','Customer data breach','Privacy','Low','Very high','PII masking, export audit','IT Admin','Open'),
 ('RSK-108','Energy cost escalation','ESG','Medium','Low','LED retrofit, solar SITE 01–02','Ravi Kumar Reddy','Mitigating');
INSERT core.EnergyMonthly(BranchId,MonthStart,Kwh,SolarShare,WasteKg,PackagingKg)
SELECT b.BranchId, DATEADD(MONTH,-m.n,DATEFROMPARTS(YEAR(@Today),MONTH(@Today),1)), ROUND(b.SqFt * (2.6 + dash.fn_R(CONCAT('en',b.BranchId,m.n))) * CASE WHEN b.BranchId = 6 THEN 1.25 ELSE 1 END,0),
       CASE WHEN b.BranchId <= 2 THEN .22 ELSE 0 END, ROUND(b.SqFt * .045 * (1 + dash.fn_R(CONCAT('wa',b.BranchId,m.n))*.3),0), ROUND(b.SqFt * .03,0)
FROM core.Branch b JOIN #N m ON m.n <= 12;

/* ---------- approvals, agents, refresh log ---------- */
INSERT dash.ApprovalRequest(ApprovalNo,ActionKey,Title,Reference,Amount,RequestedBy,SlaHours,Risk,PermissionKey,RoleKeysCsv,ChecksJson,PayloadJson,BranchId) VALUES
 ('AP-1041','purchase.po.create','Purchase order','PO-26-1188 · Casa De Gorras Fashion',486000,'Kiran Goud',4,'Medium','purchase.order.approve','owner,purchase','["Within monthly purchase budget","Supplier score acceptable","Price within 2% of last purchase"]','{"poId":1}',NULL),
 ('AP-1042','ai.reorder.execute','AI reorder recommendation','Reorder SKUs · 21-day festive demand',942000,'CLIQ AI · Reorder agent',6,'Medium','ai.recommendation.execute','purchase,owner','["Forecast model v2.1 back-tested","MOQ and lead time applied","Creates PO drafts only"]',NULL,NULL),
 ('AP-1043','inventory.adjust','Stock adjustment','SITE 03 · Kids · -46 pcs',38200,'Venkat Naidu',12,'High','inventory.adjust.approve','inventory,owner','["Second adjustment on same SKU in 30 days","Cycle count evidence attached","Requires maker != checker"]','{"branchId":3,"qty":-46,"value":38200}',3),
 ('AP-1044','pricing.override','Discount override','SITE 02 · manual 25% discount',12400,'Counter C3 · SITE 02',1,'High','pricing.override.approve','branch,owner,specialist','["Exceeds 15% policy","Same terminal flagged for void spike"]',NULL,2),
 ('AP-1045','sales.refund','Refund without bill','SITE 01 · CS-5231',6800,'Sravani K',2,'Medium','sales.refund.approve','branch,owner','["Customer found via mobile, purchase 12 days ago","Within branch refund limit"]','{"caseNo":"CS-5231"}',1),
 ('AP-1046','finance.payment.run','Payment run','14 suppliers · due <= 7 days',1862000,'Prasad Murthy',8,'Medium','finance.payment.approve','accounts,owner','["Bank balance sufficient after run","Open debit notes netted"]',NULL,NULL),
 ('AP-1047','finance.journal','Journal entry','Festive bonus provision',320000,'Prasad Murthy',24,'Low','finance.journal.approve','accounts,owner','["Matches HR payroll estimate","Reverses on next payroll posting"]','{"debitAccountId":9,"creditAccountId":14,"amount":320000}',NULL),
 ('AP-1048','inventory.transfer','Inter-branch transfer','TR-2297 · S05 -> S01',84600,'CLIQ AI · Transfer agent',6,'Low','inventory.transfer.approve','inventory,branch,owner','["Destination stock-out risk in 4 days","Source has 62 days cover"]',NULL,1),
 ('AP-1049','pricing.markdown','Markdown','Dead styles · 30% off',118000,'CLIQ AI · Pricing agent',24,'Low','pricing.markdown.approve','specialist,owner','["No sale in 90+ days","Margin after markdown still positive"]',NULL,NULL),
 ('AP-1050','marketing.campaign','Campaign spend','WhatsApp Diwali reminder · consented members',45000,'Keerthi Sharma',12,'Low','marketing.campaign.approve','crm,owner','["Consent-filtered audience","Expected ROAS 6.1x (model)"]','{"channel":"WhatsApp","budget":45000}',NULL),
 ('AP-1051','payroll.run','Payroll run','Last month payroll',1984000,'Divya Rao',24,'Medium','payroll.run.approve','hr,owner','["Attendance records pending lock","PF/ESI computed"]',NULL,NULL);
INSERT dash.AgentRun(AgentName,Domain,Status,OutputText,ApprovalNo,StartedAt,StepsJson) VALUES
 ('Reorder agent','Purchase','Awaiting approval','PO lines drafted','AP-1042',DATEADD(HOUR,-3,SYSUTCDATETIME()),'["Plan: read KPI snapshots & stock positions","Preview: draft PO lines","Validate: permission, budget & MOQ"]'),
 ('Transfer agent','Inventory','Awaiting approval','TR-2297 proposed','AP-1048',DATEADD(HOUR,-2,SYSUTCDATETIME()),'["Plan: find surplus/shortage pairs","Preview: transfer lines","Validate: cover & transit"]'),
 ('Collections agent','Accounts','Completed','42 reminders sent · Rs.6.2L promised',NULL,DATEADD(DAY,-1,SYSUTCDATETIME()),'["Plan","Preview","Validate","Approve: approved by Accounts","Execute: reminders sent","Verify & audit"]'),
 ('Pricing agent','Merchandising','Awaiting approval','Markdowns proposed','AP-1049',DATEADD(HOUR,-5,SYSUTCDATETIME()),'["Plan","Preview","Validate"]'),
 ('Roster agent','HR','Draft','Festive week roster v2',NULL,DATEADD(HOUR,-8,SYSUTCDATETIME()),'["Plan","Preview"]'),
 ('Anomaly watcher','Risk','Running','Open alerts monitored',NULL,DATEADD(MINUTE,-5,SYSUTCDATETIME()),'["Plan","Execute: scanning"]');
INSERT dash.DashboardRefreshLog(SourceName,RefreshSla,StartedAt,CompletedAt,Status,RowCnt,ErrorCode,SourceWatermark) VALUES
 ('POS sales / shift / payment','60 s',DATEADD(SECOND,-62,SYSUTCDATETIME()),DATEADD(SECOND,-61,SYSUTCDATETIME()),'ok',(SELECT COUNT(*) FROM core.SalesHeader),NULL,SYSUTCDATETIME()),
 ('Inventory availability (ATP)','60 s',DATEADD(SECOND,-65,SYSUTCDATETIME()),DATEADD(SECOND,-62,SYSUTCDATETIME()),'ok',(SELECT COUNT(*) FROM core.StockPosition),NULL,SYSUTCDATETIME()),
 ('Purchase / GRN / fulfilment','5 min',DATEADD(MINUTE,-4,SYSUTCDATETIME()),DATEADD(MINUTE,-4,SYSUTCDATETIME()),'ok',(SELECT COUNT(*) FROM core.PurchaseOrderLine),NULL,SYSUTCDATETIME()),
 ('Finance / GL posted vouchers','Near real-time',DATEADD(MINUTE,-1,SYSUTCDATETIME()),DATEADD(MINUTE,-1,SYSUTCDATETIME()),'ok',(SELECT COUNT(*) FROM core.Voucher),NULL,SYSUTCDATETIME()),
 ('HR / attendance','Daily + events',DATEADD(MINUTE,-14,SYSUTCDATETIME()),DATEADD(MINUTE,-14,SYSUTCDATETIME()),'ok',(SELECT COUNT(*) FROM core.Attendance),NULL,SYSUTCDATETIME()),
 ('Footfall – SITE 03 door sensor','5 min',DATEADD(HOUR,-3,SYSUTCDATETIME()),NULL,'crit',0,'HEARTBEAT_LOST',DATEADD(HOUR,-3,SYSUTCDATETIME())),
 ('E-invoice IRP responses','Event',DATEADD(MINUTE,-22,SYSUTCDATETIME()),DATEADD(MINUTE,-22,SYSUTCDATETIME()),'warn',7,'IRP_ERRORS',SYSUTCDATETIME());
END
GO
