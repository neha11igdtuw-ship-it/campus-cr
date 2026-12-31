import { app } from './app.ts';
import { query } from './db.ts';
import { initDatabase } from './init.ts';
import { escalateOverdue } from './routes/grievances.ts';

const port = Number(process.env.PORT ?? 4000);
const log = (level: string, msg: string, extra: object = {}) => console.log(JSON.stringify({ level, msg, ...extra }));

// Background housekeeping, so no page has to wait for it.
async function sweep() {
  try {
    const moved = await escalateOverdue();
    if (moved) log('info', 'escalated overdue grievances', { count: moved });
    await query(`DELETE FROM sessions WHERE expires_at < now()`);
    await query(`DELETE FROM room_reports WHERE created_at < now() - interval '30 days'`);
  } catch (e) {
    log('error', 'background sweep failed', { error: (e as Error).message });
  }
}

await initDatabase((msg) => log('info', msg));
const server = app.listen(port, () => log('info', `API on port ${port}`));
// Drop connections that never send a full request, so slow clients cannot tie the server up.
server.headersTimeout = 20_000;
server.requestTimeout = 30_000;
void sweep();
setInterval(sweep, 60_000);
