export function databaseSchema(env = process.env) {
  const schema = env.DATABASE_SCHEMA || "public";
  if (schema !== "public" && schema !== "maximus") {
    throw Error("DATABASE_SCHEMA deve ser public ou maximus.");
  }
  return schema;
}

export async function selectSchema(client, env = process.env) {
  const schema = databaseSchema(env);
  await client.query(`SET search_path TO ${schema}, pg_catalog`);
}
