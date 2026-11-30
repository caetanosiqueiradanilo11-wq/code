import { z } from "zod";
import type { PoolClient } from "pg";
import { audit, type Scope } from "./db";

export const date = z.string().date();
export const id = z.string().uuid();
export const money = z.number().int().positive().max(100_000_000_000);
export const leadInput = z.object({
  name:z.string().trim().min(2).max(160),
  email:z.union([z.literal(""),z.string().trim().email().max(254)]).optional(),
  phone:z.string().regex(/^[+() .\d-]{0,30}$/).optional(),
  interest:z.string().max(300).default(""),
  campaign:z.string().max(200).default(""),
  landing:z.string().max(500).default(""),
  test:z.boolean().default(false),
  utm:z.record(z.string().regex(/^utm_(source|medium|campaign|content|term)$/),z.string().max(200)).default({}),
});
export const formInput = z.object({
  title:z.string().trim().min(3).max(160), description:z.string().max(1500), service:z.string().max(300),
  campaign:z.string().max(200), confirmation:z.string().min(1).max(500),
  fields:z.object({email:z.enum(["hidden","optional","required"]),phone:z.enum(["hidden","optional","required"]),interest:z.enum(["hidden","optional","required"])}).refine(x=>x.email!=="hidden"||x.phone!=="hidden","Habilite e-mail ou telefone."),
});
export async function ingest(c: PoolClient, s: Scope, input: z.input<typeof leadInput>, channel: string, form?: string) {
  const x = leadInput.parse(input);
  const email = x.email?.toLowerCase() || null;
  let phone = x.phone?.replace(/\D/g,"") || null;
  if (phone && [10,11].includes(phone.length)) phone = "55" + phone;
  if (phone && (phone.length < 10 || phone.length > 15)) throw new Error("Informe um telefone válido.");
  if (!email && !phone) throw new Error("Informe e-mail ou telefone.");
  await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",[s.org]);
  const {rows} = await c.query("SELECT id,email,phone FROM leads WHERE org=$1 AND test=$2 AND (email=$3 OR phone=$4)",[s.org,x.test,email,phone]);
  if (rows.length > 1) {
    await c.query("INSERT INTO reviews(org,details) VALUES($1,$2)",[s.org,{...x,channel,form,matches:rows.map(r=>r.id)}]);
    return {review:true};
  }
  if (rows.length === 1) {
    const lead = rows[0].id;
    await c.query("UPDATE leads SET email=coalesce(email,$3),phone=coalesce(phone,$4) WHERE org=$1 AND id=$2",[s.org,lead,email,phone]);
    await c.query("INSERT INTO activities(org,lead,kind,note,actor) VALUES($1,$2,'Novo contato',$3,$4)",[s.org,lead,JSON.stringify({channel,campaign:x.campaign,landing:x.landing,utm:x.utm}),s.uid]);
    return {id:lead,duplicate:true};
  }
  const {rows:[lead]}=await c.query(`INSERT INTO leads(org,name,email,phone,interest,channel,campaign,form_id,landing,utm,test)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,[s.org,x.name,email,phone,x.interest,channel,x.campaign,form,x.landing,x.utm,x.test]);
  await c.query("INSERT INTO opportunities(org,lead,stage) SELECT $1,$2,id FROM stages WHERE org=$1 AND kind='open' ORDER BY rank LIMIT 1",[s.org,lead.id]);
  await c.query("INSERT INTO activities(org,lead,kind,note,actor) VALUES($1,$2,'Entrada',$3,$4)",[s.org,lead.id,channel,s.uid]);
  return {id:lead.id};
}
export async function event(c:PoolClient,org:string,scope:string,key:string) {
  return (await c.query("INSERT INTO events VALUES($1,$2,$3) ON CONFLICT DO NOTHING",[org,scope,key])).rowCount===1;
}
export async function close(c:PoolClient,s:Scope,x:{opportunity:string;amount:number;closed:string;owner:string}) {
  const {rows:[opp]}=await c.query("SELECT * FROM opportunities WHERE id=$1 FOR UPDATE",[x.opportunity]);
  if (!opp) throw new Error("Oportunidade indisponível.");
  const result=await c.query(`INSERT INTO sales(org,opportunity,lead,amount,closed,owner)
  VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(org,opportunity) DO NOTHING RETURNING id`,[s.org,opp.id,opp.lead,x.amount,x.closed,x.owner]);
  const sale = result.rows[0]?.id || (await c.query("SELECT id FROM sales WHERE opportunity=$1",[opp.id])).rows[0].id;
  if (result.rowCount) await audit(c,s,"venda.registrada",sale);
  await c.query("UPDATE opportunities SET stage=(SELECT id FROM stages WHERE kind='won' LIMIT 1),owner=$2 WHERE id=$1",[opp.id,x.owner]);
  return {sale,created:Boolean(result.rowCount)};
}
export async function payment(c:PoolClient,s:Scope,x:{sale:string;amount:number;paid:string;key:string},source="manual"){
  const {rows:[sale]} = await c.query("SELECT id,cancelled,amount FROM sales WHERE id=$1 AND org=$2 FOR UPDATE",[x.sale,s.org]);
  if (!sale) throw new Error("Venda indisponível.");
  const {rows:[balance]} = await c.query("SELECT coalesce(sum(amount),0) AS amount FROM payments WHERE sale=$1",[x.sale]);
  const paid=Number(balance.amount);
  const previous=await c.query("SELECT id FROM payments WHERE org=$1 AND id=$2",[s.org,x.key]);
  if(previous.rowCount) return;
  if ((x.amount>0 && sale.cancelled) || paid+x.amount<0 || paid+x.amount>Number(sale.amount)) throw new Error("Valor incompatível com o saldo da venda.");
  const result=await c.query("INSERT INTO payments(org,id,sale,amount,paid,source) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING",[s.org,x.key,x.sale,x.amount,x.paid,source]);
  if (result.rowCount) await audit(c,s,x.amount<0?"pagamento.estornado":"pagamento.registrado",x.sale);
}
