/* =====================================================================
   RetailCLIQ 2030 — PLATFORM (control) database
   One platform DB for the licensee; one database per tenant (company).
   Run with:  sqlcmd -S <server> -d RCQ_Platform -i 01_platform_schema.sql
   Requires SQL Server 2017+ (STRING_SPLIT, CONCAT_WS, TRIM).
   ===================================================================== */
SET NOCOUNT ON;
GO
IF SCHEMA_ID('plat') IS NULL EXEC('CREATE SCHEMA plat');
GO

/* ---------- Tenants (companies) ---------- */
IF OBJECT_ID('plat.Tenant') IS NULL
CREATE TABLE plat.Tenant(
  TenantId      INT IDENTITY(1,1) CONSTRAINT PK_Tenant PRIMARY KEY,
  TenantCode    NVARCHAR(30)  NOT NULL CONSTRAINT UQ_Tenant_Code UNIQUE,
  Name          NVARCHAR(150) NOT NULL,
  Industry      NVARCHAR(60)  NULL,
  City          NVARCHAR(60)  NULL,
  PlanCode      NVARCHAR(20)  NOT NULL CONSTRAINT DF_Tenant_Plan DEFAULT('Standard'),   -- Standard | Professional | Enterprise
  SeatLimit     INT           NOT NULL CONSTRAINT DF_Tenant_Seats DEFAULT(10),
  AnnualFee     DECIMAL(18,2) NOT NULL CONSTRAINT DF_Tenant_Fee DEFAULT(0),
  AnnualFeeLy   DECIMAL(18,2) NULL,          -- contract value 12 months ago (NRR); NULL for tenants younger than 12 months
  RenewalDate   DATE          NULL,
  AmcStatus     NVARCHAR(20)  NOT NULL CONSTRAINT DF_Tenant_Amc DEFAULT('Active'),     -- Active | Due | Overdue
  DbServer      NVARCHAR(128) NULL,      -- NULL = same server as platform DB
  DbName        NVARCHAR(128) NOT NULL,  -- tenant database name
  Timezone      NVARCHAR(50)  NOT NULL CONSTRAINT DF_Tenant_Tz DEFAULT('Asia/Kolkata'),
  CurrencyCode  CHAR(3)       NOT NULL CONSTRAINT DF_Tenant_Cur DEFAULT('INR'),
  FyStartMonth  TINYINT       NOT NULL CONSTRAINT DF_Tenant_Fy DEFAULT(4),
  IsActive      BIT           NOT NULL CONSTRAINT DF_Tenant_Active DEFAULT(1),
  CreatedAt     DATETIME2(0)  NOT NULL CONSTRAINT DF_Tenant_Created DEFAULT(SYSUTCDATETIME())
);
GO

/* ---------- Users (TenantId NULL = platform / licensee user) ---------- */
IF OBJECT_ID('plat.AppUser') IS NULL
CREATE TABLE plat.AppUser(
  UserId           INT IDENTITY(1,1) CONSTRAINT PK_AppUser PRIMARY KEY,
  TenantId         INT NULL CONSTRAINT FK_AppUser_Tenant REFERENCES plat.Tenant(TenantId),
  LoginName        NVARCHAR(100) NOT NULL,
  DisplayName      NVARCHAR(120) NOT NULL,
  Email            NVARCHAR(150) NULL,
  Title            NVARCHAR(150) NULL,
  PasswordHash     NVARCHAR(200) NOT NULL,          -- bcrypt
  IsActive         BIT NOT NULL CONSTRAINT DF_AppUser_Active DEFAULT(1),
  MfaEnabled       BIT NOT NULL CONSTRAINT DF_AppUser_Mfa DEFAULT(0),
  FailedLoginCount INT NOT NULL CONSTRAINT DF_AppUser_Fail DEFAULT(0),
  LockedUntil      DATETIME2(0) NULL,
  LastLoginAt      DATETIME2(0) NULL,
  PasswordChangedAt DATETIME2(0) NULL,
  CreatedAt        DATETIME2(0) NOT NULL CONSTRAINT DF_AppUser_Created DEFAULT(SYSUTCDATETIME())
);
GO
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='UX_AppUser_Tenant_Login')
  CREATE UNIQUE INDEX UX_AppUser_Tenant_Login ON plat.AppUser(TenantId, LoginName) WHERE TenantId IS NOT NULL;
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='UX_AppUser_Platform_Login')
  CREATE UNIQUE INDEX UX_AppUser_Platform_Login ON plat.AppUser(LoginName) WHERE TenantId IS NULL;
GO

/* ---------- Roles, permissions, modules ---------- */
IF OBJECT_ID('plat.Role') IS NULL
CREATE TABLE plat.Role(
  RoleId       INT IDENTITY(1,1) CONSTRAINT PK_Role PRIMARY KEY,
  RoleKey      NVARCHAR(40)  NOT NULL CONSTRAINT UQ_Role_Key UNIQUE,
  Name         NVARCHAR(100) NOT NULL,
  LevelCode    NVARCHAR(10)  NOT NULL,      -- L0 | L1 | L2-B | L2-A ... | L3
  Family       NVARCHAR(100) NOT NULL,
  ScopeType    NVARCHAR(20)  NOT NULL,      -- PLATFORM | COMPANY | BRANCH | COUNTER
  IsPlatform   BIT NOT NULL CONSTRAINT DF_Role_Platform DEFAULT(0),
  DefaultCardsCsv NVARCHAR(1000) NULL       -- default personal KPI cards
);
IF OBJECT_ID('plat.Permission') IS NULL
CREATE TABLE plat.Permission(
  PermissionKey NVARCHAR(80) NOT NULL CONSTRAINT PK_Permission PRIMARY KEY,
  Description   NVARCHAR(200) NULL,
  IsSensitive   BIT NOT NULL CONSTRAINT DF_Perm_Sens DEFAULT(0)
);
IF OBJECT_ID('plat.RolePermission') IS NULL
CREATE TABLE plat.RolePermission(
  RoleId INT NOT NULL REFERENCES plat.Role(RoleId),
  PermissionKey NVARCHAR(80) NOT NULL REFERENCES plat.Permission(PermissionKey),
  CONSTRAINT PK_RolePermission PRIMARY KEY(RoleId, PermissionKey)
);
IF OBJECT_ID('plat.Module') IS NULL
CREATE TABLE plat.Module(
  ModuleKey     NVARCHAR(10)  NOT NULL CONSTRAINT PK_Module PRIMARY KEY,   -- m00..m17
  Name          NVARCHAR(100) NOT NULL,
  GroupName     NVARCHAR(40)  NOT NULL,
  PermissionKey NVARCHAR(80)  NOT NULL REFERENCES plat.Permission(PermissionKey),
  SortOrder     INT NOT NULL,
  Description   NVARCHAR(400) NULL
);
IF OBJECT_ID('plat.RoleModule') IS NULL
CREATE TABLE plat.RoleModule(
  RoleId INT NOT NULL REFERENCES plat.Role(RoleId),
  ModuleKey NVARCHAR(10) NOT NULL REFERENCES plat.Module(ModuleKey),
  CONSTRAINT PK_RoleModule PRIMARY KEY(RoleId, ModuleKey)
);
IF OBJECT_ID('plat.UserRole') IS NULL
CREATE TABLE plat.UserRole(
  UserId INT NOT NULL REFERENCES plat.AppUser(UserId),
  RoleId INT NOT NULL REFERENCES plat.Role(RoleId),
  CONSTRAINT PK_UserRole PRIMARY KEY(UserId, RoleId)
);
/* Data scope: NULL BranchCode = all branches of the tenant */
IF OBJECT_ID('plat.UserScope') IS NULL
CREATE TABLE plat.UserScope(
  UserScopeId INT IDENTITY(1,1) CONSTRAINT PK_UserScope PRIMARY KEY,
  UserId      INT NOT NULL REFERENCES plat.AppUser(UserId),
  BranchCode  NVARCHAR(20) NULL,
  CounterCode NVARCHAR(20) NULL
);
/* Modules licensed per tenant */
IF OBJECT_ID('plat.TenantModule') IS NULL
CREATE TABLE plat.TenantModule(
  TenantId  INT NOT NULL REFERENCES plat.Tenant(TenantId),
  ModuleKey NVARCHAR(10) NOT NULL REFERENCES plat.Module(ModuleKey),
  IsEnabled BIT NOT NULL CONSTRAINT DF_TenantModule_En DEFAULT(1),
  LastUsedAt DATETIME2(0) NULL,
  CONSTRAINT PK_TenantModule PRIMARY KEY(TenantId, ModuleKey)
);
GO

/* ---------- Sessions & security events ---------- */
IF OBJECT_ID('plat.RefreshToken') IS NULL
CREATE TABLE plat.RefreshToken(
  TokenId   BIGINT IDENTITY(1,1) CONSTRAINT PK_RefreshToken PRIMARY KEY,
  UserId    INT NOT NULL REFERENCES plat.AppUser(UserId),
  TokenHash CHAR(64) NOT NULL,                 -- SHA-256 hex of the opaque token
  ExpiresAt DATETIME2(0) NOT NULL,
  RevokedAt DATETIME2(0) NULL,
  ReplacedByHash CHAR(64) NULL,
  CreatedIp NVARCHAR(64) NULL,
  CreatedAt DATETIME2(0) NOT NULL CONSTRAINT DF_RT_Created DEFAULT(SYSUTCDATETIME())
);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_RefreshToken_Hash')
  CREATE INDEX IX_RefreshToken_Hash ON plat.RefreshToken(TokenHash);
IF OBJECT_ID('plat.AuthEvent') IS NULL
CREATE TABLE plat.AuthEvent(
  EventId   BIGINT IDENTITY(1,1) CONSTRAINT PK_AuthEvent PRIMARY KEY,
  TenantId  INT NULL,
  UserId    INT NULL,
  LoginName NVARCHAR(100) NULL,
  EventType NVARCHAR(30) NOT NULL,             -- LOGIN_OK | LOGIN_FAIL | LOCKED | LOGOUT | REFRESH | TENANT_SWITCH
  Ip        NVARCHAR(64) NULL,
  UserAgent NVARCHAR(300) NULL,
  Detail    NVARCHAR(400) NULL,
  CreatedAt DATETIME2(0) NOT NULL CONSTRAINT DF_AuthEvent_Created DEFAULT(SYSUTCDATETIME())
);
GO

/* ---------- Licensee portfolio data ---------- */
IF OBJECT_ID('plat.SupportTicket') IS NULL
CREATE TABLE plat.SupportTicket(
  TicketId INT IDENTITY(1,1) CONSTRAINT PK_SupportTicket PRIMARY KEY,
  TenantId INT NOT NULL REFERENCES plat.Tenant(TenantId),
  Title NVARCHAR(200) NOT NULL,
  Priority NVARCHAR(10) NOT NULL,
  Status NVARCHAR(20) NOT NULL,                -- Open | In progress | Resolved
  SlaHours INT NOT NULL,
  OpenedAt DATETIME2(0) NOT NULL,
  FirstResponseAt DATETIME2(0) NULL,
  ResolvedAt DATETIME2(0) NULL
);
IF OBJECT_ID('plat.TenantCostMonthly') IS NULL
CREATE TABLE plat.TenantCostMonthly(
  TenantId INT NOT NULL REFERENCES plat.Tenant(TenantId),
  MonthStart DATE NOT NULL,
  InfraCost DECIMAL(18,2) NOT NULL,
  AiCost DECIMAL(18,2) NOT NULL,
  CONSTRAINT PK_TenantCostMonthly PRIMARY KEY(TenantId, MonthStart)
);
IF OBJECT_ID('plat.TenantUsageMonthly') IS NULL
CREATE TABLE plat.TenantUsageMonthly(
  TenantId INT NOT NULL REFERENCES plat.Tenant(TenantId),
  MonthStart DATE NOT NULL,
  ActiveUsers INT NOT NULL,
  Logins INT NOT NULL,
  GmvAmount DECIMAL(18,2) NOT NULL,
  CONSTRAINT PK_TenantUsageMonthly PRIMARY KEY(TenantId, MonthStart)
);
GO

/* ---------- Convenience view: effective permissions per user ---------- */
CREATE OR ALTER VIEW plat.vw_UserPermission AS
SELECT DISTINCT ur.UserId, rp.PermissionKey
FROM plat.UserRole ur JOIN plat.RolePermission rp ON rp.RoleId = ur.RoleId;
GO
CREATE OR ALTER VIEW plat.vw_UserModule AS
SELECT DISTINCT u.UserId, rm.ModuleKey
FROM plat.AppUser u
JOIN plat.UserRole ur ON ur.UserId = u.UserId
JOIN plat.RoleModule rm ON rm.RoleId = ur.RoleId
LEFT JOIN plat.TenantModule tm ON tm.TenantId = u.TenantId AND tm.ModuleKey = rm.ModuleKey
WHERE u.TenantId IS NULL OR ISNULL(tm.IsEnabled,0) = 1;   -- tenant users only see licensed modules
GO
