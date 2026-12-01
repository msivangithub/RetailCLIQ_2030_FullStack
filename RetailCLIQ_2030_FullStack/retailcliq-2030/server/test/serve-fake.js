'use strict';
/* Run the API + built React app against the in-memory fake DB (UI demo without SQL Server):
 *   cd client && npm run build && cd ../server && node test/serve-fake.js   → http://localhost:4000 */
process.env.JWT_SECRET = process.env.JWT_SECRET || 'fake-db-demo-secret-fake-db-demo-secret';
process.env.EXPOSE_DEMO_LOGINS = 'true';
require('./fake-db').install();
const { createApp } = require('../src/app');
const port = +process.env.PORT || 4000;
createApp().listen(port, () => console.log(`[fake] http://localhost:${port}  (no database — synthetic data)`)); // eslint-disable-line no-console
