import { randomBytes, scryptSync } from "node:crypto";
import pg from "pg";
import { selectSchema } from "../lib/database-config.mjs";
import { Secret } from "otpauth";

const { DATABASE_URL, MAXIMUS_ADMIN_EMAIL, MAXIMUS_ADMIN_PASSWORD } = process.env;
if (!DATABASE_URL || !MAXIMUS_ADMIN_EMAIL || !MAXIMUS_ADMIN_PASSWORD || MAXIMUS_ADMIN_PASSWORD.length < 12) {
  throw Error("Defina DATABASE_URL, MAXIMUS_ADMIN_EMAIL e MAXIMUS_ADMIN_PASSWORD com pelo menos 12 caracteres.");
}
const salt = randomBytes(16).toString("hex");
const hash = salt + "." + scryptSync(MAXIMUS_ADMIN_PASSWORD, salt, 64).toString("hex");
const secret = new Secret({ size: 20 }).base32;
const c = new pg.Client({ connectionString: DATABASE_URL });
await c.connect();
try {
  await selectSchema(c);
  const result = await c.query("INSERT INTO users(email,name,password,platform,totp) VALUES($1,'Admin Maximus',$2,true,$3) ON CONFLICT DO NOTHING", [MAXIMUS_ADMIN_EMAIL.trim().toLowerCase(), hash, secret]);
  if (!result.rowCount) throw Error("Já existe uma conta com esse e-mail.");
  console.log("Adicione a chave abaixo ao seu autenticador TOTP. Guarde-a em local seguro.");
  console.log(secret);
} finally { await c.end(); }
