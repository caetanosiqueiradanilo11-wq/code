import { z } from "zod";
import type { PoolClient } from "pg";
import { audit, type Scope } from "./db";
import { id } from "./crm";

const ids=z.array(id).min(1).max(100).refine(values=>new Set(values).size===values.length);
const action=z.discriminatedUnion("kind",[
  z.object({kind:z.literal("tasks"),ids,title:z.string().trim().min(1).max(300),due:z.string().datetime({local:true})}),
  z.object({kind:z.literal("move"),ids,stage:id}),
]);
type Action=z.infer<typeof action>;

async function targets(c:PoolClient,x:Action){
  if(x.kind==="tasks"){
    return (await c.query("SELECT id,name FROM leads WHERE id=ANY($1::uuid[]) ORDER BY name FOR UPDATE",[x.ids])).rows;
  }
  const stage=(await c.query("SELECT name FROM stages WHERE id=$1 AND kind='open'",[x.stage])).rows[0];
  if(!stage) throw Error("Selecione uma etapa aberta. Fechamentos e perdas exigem os detalhes da oportunidade.");
  return (await c.query(`SELECT o.id,l.name, $2::text AS stage FROM opportunities o JOIN leads l ON (l.org,l.id)=(o.org,o.lead)
    WHERE o.id=ANY($1::uuid[]) ORDER BY l.name FOR UPDATE OF o`,[x.ids,stage.name])).rows;
}

export async function prepare(c:PoolClient,s:Scope,input:unknown){
  const x=action.parse(input);
  const rows=await targets(c,x);
  if(rows.length!==x.ids.length) throw Error("Alguns registros não estão disponíveis na sua carteira.");
  await c.query("DELETE FROM assistant_actions WHERE expires<now()");
  const {rows:[preview]}=await c.query("INSERT INTO assistant_actions(org,uid,payload) VALUES($1,$2,$3) RETURNING id",[s.org,s.uid,x]);
  return {id:preview.id,rows,kind:x.kind,title:x.kind==="tasks"?x.title:undefined,due:x.kind==="tasks"?x.due:undefined};
}

export async function confirm(c:PoolClient,s:Scope,key:string,timezone:string){
  const {rows:[preview]}=await c.query("DELETE FROM assistant_actions WHERE id=$1 AND expires>now() RETURNING payload",[id.parse(key)]);
  if(!preview) throw Error("Prévia expirada ou já confirmada. Gere uma nova prévia.");
  const x=action.parse(preview.payload);
  const rows=await targets(c,x);
  if(rows.length!==x.ids.length) throw Error("A carteira foi alterada. Gere uma nova prévia.");
  if(x.kind==="tasks"){
    await c.query(`INSERT INTO tasks(org,lead,title,due)
      SELECT $1,id,$2,$3::timestamp AT TIME ZONE $4 FROM leads WHERE id=ANY($5::uuid[])`,[s.org,x.title,x.due,timezone,x.ids]);
  }else{
    await c.query("UPDATE opportunities SET stage=$2,loss=NULL WHERE id=ANY($1::uuid[])",[x.ids,x.stage]);
  }
  await audit(c,s,x.kind==="tasks"?"assistente.tarefas_criadas":"assistente.oportunidades_movidas",key);
  return {count:rows.length};
}
