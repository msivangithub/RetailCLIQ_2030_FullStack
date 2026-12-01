'use strict';
/**
 * Create / update a user.
 *   npm run user:create -- --tenant MSD --login ravi@acme.in --name "Ravi" --role owner --password "S3cure!pass" [--branch BMS10001] [--counter C2] [--title "MD"]
 *   --tenant PLATFORM creates a licensee user.
 */
const bcrypt = require('bcryptjs');
const { db, log } = require('./lib');

async function upsertUser({ tenant, login, name, role, password, branches = [], counter = null, title = null, email = null }) {
  if (!password || password.length < 8) throw new Error('Password must be at least 8 characters');
  const hash = await bcrypt.hash(password, 11);
  const isPlat = String(tenant).toUpperCase() === 'PLATFORM';
  const [t] = isPlat ? [{ TenantId: null }] : await db.query(db.platformPool(), 'SELECT TenantId FROM plat.Tenant WHERE TenantCode=@c', { c: String(tenant).toUpperCase() });
  if (!t) throw new Error(`Unknown tenant ${tenant}`);
  const [r] = await db.query(db.platformPool(), 'SELECT RoleId, IsPlatform FROM plat.Role WHERE RoleKey=@r', { r: role });
  if (!r) throw new Error(`Unknown role ${role}`);
  if (!!r.IsPlatform !== isPlat) throw new Error(`Role ${role} ${r.IsPlatform ? 'is platform-only' : 'is tenant-only'}`);
  const [u] = await db.query(db.platformPool(), `
    DECLARE @id INT = (SELECT UserId FROM plat.AppUser WHERE LoginName=@l AND ((@t IS NULL AND TenantId IS NULL) OR TenantId=@t));
    IF @id IS NULL BEGIN INSERT plat.AppUser(TenantId,LoginName,DisplayName,Email,Title,PasswordHash,PasswordChangedAt) VALUES(@t,@l,@n,@e,@ti,@h,SYSUTCDATETIME()); SET @id=SCOPE_IDENTITY(); END
    ELSE UPDATE plat.AppUser SET DisplayName=@n, Email=@e, Title=@ti, PasswordHash=@h, IsActive=1, FailedLoginCount=0, LockedUntil=NULL, PasswordChangedAt=SYSUTCDATETIME() WHERE UserId=@id;
    DELETE plat.UserRole WHERE UserId=@id; INSERT plat.UserRole(UserId,RoleId) VALUES(@id,@r);
    DELETE plat.UserScope WHERE UserId=@id;
    SELECT @id AS UserId;`, { t: t.TenantId, l: login, n: name, e: email || (login.includes('@') ? login : null), ti: title, h: hash, r: r.RoleId });
  for (const b of branches) await db.query(db.platformPool(), 'INSERT plat.UserScope(UserId,BranchCode,CounterCode) VALUES(@u,@b,@c)', { u: u.UserId, b, c: counter });
  return u.UserId;
}

if (require.main === module) {
  const a = process.argv.slice(2); const arg = k => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : undefined; };
  upsertUser({ tenant: arg('tenant') || 'PLATFORM', login: arg('login'), name: arg('name') || arg('login'), role: arg('role'), password: arg('password'),
    branches: arg('branch') ? arg('branch').split(',') : [], counter: arg('counter') || null, title: arg('title') || null })
    .then(id => { log(`user ${arg('login')} saved (UserId ${id})`); process.exit(0); }).catch(e => { console.error(e.message); process.exit(1); }); // eslint-disable-line no-console
}
module.exports = { upsertUser };
