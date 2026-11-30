import { createHmac, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import type { PoolClient } from "pg";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createCompany, createSession, secureCookies, sessionResponse } from "./auth-session";
import { db, digest, limit, passwordHash, RateLimitError, token, transaction, verifyPassword } from "./db";
import { passwordMaxLength, passwordMinLength } from "./password-rules";
import { sendSignupCode, SignupMailError } from "./signup-mail";

const cookieName = "maximus_pending_signup";
const attemptLimit = 5;
const sendLimit = 8;
const pendingExpiryMessage = "Este cadastro expirou. Preencha seus dados novamente.";
const unavailableEmail = "Não foi possível cadastrar este e-mail. Entre com sua conta ou use o link de convite que recebeu.";
const credentials = z.object({
  name:z.string().trim().min(2).max(160),
  email:z.string().trim().toLowerCase().email().max(254),
  password:z.string().min(passwordMinLength).max(passwordMaxLength),
  passwordConfirmation:z.string().max(passwordMaxLength),
}).refine(data=>data.password===data.passwordConfirmation);
const verification = z.object({code:z.string().regex(/^\d{6}$/)});

type Pending = {
  email:string;
  browser_hash:string;
  name:string;
  password:string;
  code_hash:string;
  code_expires:Date;
  resend_at:Date;
  expires:Date;
  attempts:number;
  sends:number;
};

function publicState(pending:Pending) {
  const at=pending.email.lastIndexOf("@");
  const mailbox=pending.email.slice(0,at);
  const domain=pending.email.slice(at+1);
  return {
    maskedEmail:`${mailbox.charAt(0)}***@${domain.charAt(0)}***${domain.slice(domain.lastIndexOf("."))}`,
    resendAt:pending.resend_at.getTime(),
    expiresAt:pending.code_expires.getTime(),
    serverNow:Date.now(),
  };
}

function codeHash(email:string, code:string) {
  const secret=process.env.SIGNUP_CODE_SECRET;
  if(!secret || secret.length<32) {
    throw new SignupMailError("A verificação por e-mail ainda não está disponível.", "configuration", {missing:["SIGNUP_CODE_SECRET"]});
  }
  return createHmac("sha256",secret).update(email+"\n"+code).digest("hex");
}

async function send(c:PoolClient, pending:Pick<Pending,"email"|"name"|"password">, browser:string, previous?:Pending, replacedBrowser?:string) {
  let code:string;
  let hash:string;
  do {
    code=String(randomInt(1_000_000)).padStart(6,"0");
    hash=codeHash(pending.email,code);
  } while(hash===previous?.code_hash);

  if(replacedBrowser) await c.query("DELETE FROM pending_signups WHERE browser_hash=$1 AND email<>$2",[digest(replacedBrowser),pending.email]);
  const {rows:[updated]}=await c.query<Pending>(`INSERT INTO pending_signups
    (email,name,password,browser_hash,code_hash,resend_at,code_expires,sends,expires)
    VALUES($1,$2,$3,$4,$5,clock_timestamp()+interval '60 seconds',clock_timestamp()+interval '10 minutes',$6,greatest($7::timestamptz,clock_timestamp()+interval '10 minutes'))
    ON CONFLICT(email) DO UPDATE SET name=excluded.name,password=excluded.password,browser_hash=excluded.browser_hash,
      code_hash=excluded.code_hash,resend_at=excluded.resend_at,code_expires=excluded.code_expires,
      sends=excluded.sends,expires=excluded.expires,attempts=0
    RETURNING *`,[
      pending.email,pending.name,pending.password,digest(browser),hash,(previous?.sends??0)+1,
      previous?.expires??new Date(Date.now()+86_400_000),
    ]);
  await sendSignupCode(pending.email,code);
  return updated;
}

async function unavailable(c:PoolClient,email:string) {
  return Boolean((await c.query(`SELECT 1 FROM users WHERE email=$1
    UNION ALL SELECT 1 FROM invites i JOIN companies co ON co.id=i.org
    WHERE i.email=$1 AND i.expires>now() AND co.active LIMIT 1`,[email])).rowCount);
}

function blockedSend(pending:Pending) {
  if(pending.sends>=sendLimit) return {error:"Limite de envios atingido para este cadastro. Tente novamente depois que o cadastro expirar.",status:429};
  if(pending.resend_at.getTime()>Date.now()) return {error:"Aguarde 60 segundos entre os envios do código.",status:429};
  return null;
}

function challengeResponse(req:NextRequest,browser:string,pending:Pending) {
  const res=NextResponse.json({pending:publicState(pending)});
  res.cookies.set(cookieName,browser,{httpOnly:true,sameSite:"lax",path:"/api/signup",secure:secureCookies(req),expires:pending.expires});
  return res;
}

function databaseConfiguration() {
  const value=process.env.DATABASE_URL;
  if(!value?.trim()) return "missing";
  try {
    const url=new URL(value);
    return ["postgresql:","postgres:"].includes(url.protocol) && url.hostname ? null : "invalid";
  } catch {
    return "invalid";
  }
}

function driverCode(cause:unknown) {
  const code=(cause as {code?:unknown}|null)?.code;
  return typeof code==="string" && /^[A-Z0-9_]{2,24}$/.test(code)?code:undefined;
}

export async function signup(req:NextRequest, action:string|undefined, body:unknown, ip:string) {
  const json=NextResponse.json;
  let phase="configuration";
  const operation=req.method==="GET"?"resume":action==="resend"||action==="verify"?action:"start";
  const report=(details:Record<string,unknown>)=>{
    const reference=randomUUID();
    console.error("signup_failed",{reference,operation,phase,...details});
    return reference;
  };
  const requireDatabase=()=>{
    const issue=databaseConfiguration();
    if(!issue) return null;
    const reference=report({dependency:"postgres",variable:"DATABASE_URL",reason:issue});
    return json({error:"O cadastro está temporariamente indisponível porque a conexão com o banco ainda não foi configurada.",reference},{status:503});
  };
  const browser=req.cookies.get(cookieName)?.value;
  const browserHash=browser && /^[\w-]{43}$/.test(browser)?digest(browser):null;
  try {
    if(req.method==="GET" && !action) {
      if(!browserHash) return json({pending:null});
      const configError=requireDatabase();
      if(configError) return configError;
      phase="pending_read";
      const {rows:[pending]}=await db.query<Pending>("SELECT * FROM pending_signups WHERE browser_hash=$1 AND expires>now()",[browserHash]);
      return json({pending:pending?publicState(pending):null});
    }
    if(req.method!=="POST") return json({error:"Recurso indisponível."},{status:404});

    if(!action) {
      const x=credentials.parse(body);
      const configError=requireDatabase();
      if(configError) return configError;
      phase="rate_limit";
      await limit("signup-start:"+ip,20);
      await limit("signup-start-email:"+x.email,10);
      phase="pending_cleanup";
      await db.query(`DELETE FROM pending_signups WHERE email IN
        (SELECT email FROM pending_signups WHERE expires<now() ORDER BY expires LIMIT 50 FOR UPDATE SKIP LOCKED)`);
      phase="pending_read";
      return await transaction(async c=>{
        await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,31811))",[x.email]);
        if(await unavailable(c,x.email)) return json({error:unavailableEmail},{status:409});
        const {rows:[previous]}=await c.query<Pending>("SELECT * FROM pending_signups WHERE email=$1 AND expires>now() FOR UPDATE",[x.email]);
        const sameBrowser=Boolean(previous && browserHash===previous.browser_hash);
        if(previous && sameBrowser && verifyPassword(x.password,previous.password) && previous.name===x.name) {
          return challengeResponse(req,browser!,previous);
        }
        if(previous) {
          if(!sameBrowser && !verifyPassword(x.password,previous.password)) {
            return json({error:"Já existe um cadastro pendente para este e-mail. Use a senha original ou retome no mesmo navegador."},{status:409});
          }
          const blocked=blockedSend(previous);
          if(blocked) return json({error:blocked.error},{status:blocked.status});
        }
        await limit("signup-email-send:"+x.email,8,c);
        phase="pending_write";
        const nextBrowser=token();
        const pending=await send(c,{email:x.email,name:x.name,password:passwordHash(x.password)},nextBrowser,previous,browserHash?browser:undefined);
        return challengeResponse(req,nextBrowser,pending);
      });
    }

    if(action!=="resend" && action!=="verify") return json({error:"Recurso indisponível."},{status:404});
    if(!browserHash || !browser) return json({error:pendingExpiryMessage,restart:true},{status:410});
    const code=action==="verify"?verification.parse(body).code:undefined;
    const configError=requireDatabase();
    if(configError) return configError;
    phase="rate_limit";
    await limit("signup-"+action+":"+ip,action==="verify"?40:15);
    phase="pending_read";
    return await transaction(async c=>{
      const {rows:[pending]}=await c.query<Pending>("SELECT * FROM pending_signups WHERE browser_hash=$1 AND expires>now() FOR UPDATE",[browserHash]);
      if(!pending) return json({error:pendingExpiryMessage,restart:true},{status:410});
      if(action==="resend") {
        const blocked=blockedSend(pending);
        if(blocked) return json({error:blocked.error,pending:publicState(pending)},{status:blocked.status});
        if(await unavailable(c,pending.email)) return json({error:unavailableEmail},{status:409});
        await limit("signup-email-send:"+pending.email,8,c);
        phase="pending_write";
        return challengeResponse(req,browser,await send(c,pending,browser,pending));
      }
      if(pending.code_expires.getTime()<=Date.now()) return json({error:"O código expirou. Solicite um novo código."},{status:410});
      if(pending.attempts>=attemptLimit) return json({error:"Limite de tentativas atingido. Solicite um novo código."},{status:429});
      if(!timingSafeEqual(Buffer.from(pending.code_hash,"hex"),Buffer.from(codeHash(pending.email,code!),"hex"))) {
        await c.query("UPDATE pending_signups SET attempts=attempts+1 WHERE email=$1",[pending.email]);
        if(pending.attempts+1>=attemptLimit) return json({error:"Limite de tentativas atingido. Solicite um novo código."},{status:429});
        return json({error:"Código incorreto. Confira os 6 dígitos e tente novamente."},{status:400});
      }
      if(await unavailable(c,pending.email)) return json({error:unavailableEmail},{status:409});
      phase="account_create";
      const {rows:[account]}=await c.query(`INSERT INTO users(email,name,password,platform,email_verified_at)
        VALUES($1,$2,$3,false,now()) ON CONFLICT(email) DO NOTHING RETURNING id`,[pending.email,pending.name,pending.password]);
      if(!account) return json({error:unavailableEmail},{status:409});
      phase="workspace_create";
      const org=await createCompany(c,pending.name);
      await c.query("INSERT INTO memberships(org,uid,role,active) VALUES($1,$2,'admin',true)",[org,account.id]);
      await c.query("INSERT INTO audit(org,actor,action,target) VALUES($1,$2,'conta.email_confirmado',$2)",[org,account.id]);
      await c.query("DELETE FROM pending_signups WHERE email=$1",[pending.email]);
      phase="session_create";
      const response=sessionResponse(req,await createSession(c,account.id,org),201);
      response.cookies.set(cookieName,"",{httpOnly:true,sameSite:"lax",path:"/api/signup",secure:secureCookies(req),maxAge:0});
      return response;
    });
  } catch(error) {
    if(error instanceof z.ZodError) {
      return json({error:"Confira o nome, o e-mail, as senhas ou o código de verificação."},{status:400});
    }
    if(error instanceof RateLimitError) return json({error:error.message},{status:429});
    if(error instanceof SignupMailError) {
      const reference=report({dependency:"email_verification",reason:error.reason,...error.diagnostic});
      return json({error:error.message,reference},{status:503});
    }

    const code=driverCode(error);
    const incompleteSchema=code==="42P01" || code==="42703";
    const reference=report({dependency:"postgres",code,reason:incompleteSchema?"schema_not_ready":"operation_failed"});
    const message=incompleteSchema
      ?"O banco de dados do cadastro ainda está sendo preparado. Tente novamente mais tarde."
      :"O cadastro não conseguiu acessar o banco de dados. Tente novamente em instantes.";
    return json({error:message,reference},{status:503});
  }
}
