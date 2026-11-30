import type { Pool, PoolClient } from "pg";
import { NextRequest, NextResponse } from "next/server";
import { digest, token } from "./db";

export const sessionCookie = "maximus_session";
export const secureCookies = (req:NextRequest) => (process.env.APP_ORIGIN||req.nextUrl.origin).startsWith("https:");

const initialStages=[["Novo","open"],["Em atendimento","open"],["Qualificado","open"],["Proposta enviada","open"],["Ganho","won"],["Perdido","lost"]];

export async function createCompany(c:PoolClient,name:string,timezone="America/Sao_Paulo") {
  const {rows:[company]}=await c.query("INSERT INTO companies(name,timezone) VALUES($1,$2) RETURNING id",[name,timezone]);
  for (const [rank,[stage,kind]] of initialStages.entries()) {
    await c.query("INSERT INTO stages(org,name,rank,kind) VALUES($1,$2,$3,$4)",[company.id,stage,rank,kind]);
  }
  return company.id;
}

export async function createSession(c:PoolClient | Pool, uid:string, org:string|null) {
  const value=token();
  await c.query("INSERT INTO sessions VALUES($1,$2,$3,now()+interval '12 hours')",[digest(value),uid,org]);
  return value;
}

export function sessionResponse(req:NextRequest,value:string,status=200) {
  const res=NextResponse.json({ok:true},{status});
  res.cookies.set(sessionCookie,value,{httpOnly:true,sameSite:"lax",path:"/",secure:secureCookies(req),maxAge:43200});
  return res;
}
