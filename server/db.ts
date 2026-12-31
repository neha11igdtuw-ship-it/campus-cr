import pg from 'pg';

export const TZ = process.env.TZ_NAME ?? 'Asia/Kolkata';

// Keep DATE columns as 'YYYY-MM-DD' strings so they never shift across time zones.
pg.types.setTypeParser(1082, (v) => v);

// Fail fast instead of hanging: wait at most 5 s for a connection and 10 s for any statement.
export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL ?? 'postgresql:///cr_app',
  max: 10,
  connectionTimeoutMillis: 5_000,
  idleTimeoutMillis: 30_000,
  statement_timeout: 10_000,
});
pool.on('error', (err) => console.error(JSON.stringify({ level: 'error', msg: 'idle database client failed', error: err.message })));

export async function query<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await pool.query(sql, params)).rows as T[];
}

export async function tx<T>(fn: (q: typeof query) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(async (sql, params = []) => (await client.query(sql, params)).rows as any);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
