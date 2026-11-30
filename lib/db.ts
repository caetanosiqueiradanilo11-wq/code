import { Pool, type PoolClient } from "pg";
import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

import { selectSchema } from "./database-config.mjs";

export const db = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 5,
  connectionTimeoutMillis: 10_000,
  onConnect: selectSchema,
});
export const digest = (value: string) => createHash("sha256").update(value).digest("hex");
export const token = () => randomBytes(32).toString("base64url");
export function passwordHash(password: string, salt = randomBytes(16).toString("hex")) {
  return salt + "." + scryptSync(password, salt, 64).toString("hex");
}
export function verifyPassword(password: string, hash: string) {
  const candidate = passwordHash(password, hash.split(".")[0]);
  return candidate.length === hash.length && timingSafeEqual(Buffer.from(candidate), Buffer.from(hash));
}
export type Scope = { org: string; uid?: string; role: string };
export async function transaction<T>(fn: (client: PoolClient) => Promise<T>, scope?: Scope) {
  const c = await db.connect();
  try {
    await c.query("BEGIN");
    if (scope) {
      await c.query("SET LOCAL ROLE maximus_app");
      await c.query("SELECT set_config('maximus.org',$1,true),set_config('maximus.uid',$2,true),set_config('maximus.role',$3,true)", [scope.org,scope.uid || "",scope.role]);
    }
    const result = await fn(c);
    await c.query("COMMIT");
    return result;
  } catch (error) {
    await c.query("ROLLBACK");
    throw error;
  } finally { c.release(); }
}
export function audit(c: PoolClient, scope: Scope, action: string, target?: string) {
  return c.query("INSERT INTO audit(org,actor,action,target) VALUES($1,$2,$3,$4)",[scope.org,scope.uid,action,target]);
}
export class RateLimitError extends Error {}

export async function limit(key: string, max: number, client: PoolClient | Pool = db) {
  const {rows:[row]} = await client.query(`INSERT INTO rate_limits VALUES($1,1,now()+interval '10 minutes')
  ON CONFLICT(key) DO UPDATE SET count=CASE WHEN rate_limits.expires < now() THEN 1 ELSE rate_limits.count+1 END,
  expires=CASE WHEN rate_limits.expires < now() THEN excluded.expires ELSE rate_limits.expires END RETURNING count`,[digest(key)]);
  if (row.count > max) throw new RateLimitError("Limite de tentativas atingido. Tente novamente em alguns minutos.");
}
