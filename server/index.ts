import { app } from './app.ts';
import { initDatabase } from './init.ts';
import { escalateOverdue } from './routes/grievances.ts';

const port = Number(process.env.PORT ?? 4000);
const sweep = () => escalateOverdue().catch((e) => console.error('Escalation sweep failed', e));

await initDatabase();
app.listen(port, () => console.log(`API on port ${port}`));
sweep();
setInterval(sweep, 10 * 60_000);
