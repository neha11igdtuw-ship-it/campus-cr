// Create or reset a Dean account:  DEAN_PASSWORD=... npm run admin:dean -- dean@igdtuw.ac.in "Dean Name"
import { pool } from './db.ts';
import { createDean, initDatabase } from './init.ts';

const [email, name = 'Dean'] = process.argv.slice(2);
const password = process.env.DEAN_PASSWORD;
if (!email || !password) {
  console.error('Usage: DEAN_PASSWORD=... npm run admin:dean -- <email> ["Name"]');
  process.exit(1);
}
await initDatabase();
await createDean(name, email, password);
console.log(`Dean account ready: ${email}`);
await pool.end();
