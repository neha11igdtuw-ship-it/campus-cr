import pg from 'pg';

export const TZ = process.env.TZ_NAME ?? 'Asia/Kolkata';

// Keep DATE columns as 'YYYY-MM-DD' strings so they never shift across time zones.
pg.types.setTypeParser(1082, (v) => v);

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? 'postgresql:///cr_app' });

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
