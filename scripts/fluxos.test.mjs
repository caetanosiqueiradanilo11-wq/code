import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHmac, randomUUID, scryptSync } from "node:crypto";
import { createServer } from "node:net";
import { createServer as createHttpServer } from "node:http";
import EmbeddedPostgres from "embedded-postgres";
import { Secret, TOTP } from "otpauth";
import { chromium, devices } from "playwright-core";
import { migrate } from "./migrate.mjs";

async function freePort() {
  const server=createServer();
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const {port}=server.address();
  await new Promise(resolve=>server.close(resolve));
  return port;
}
test("Captação, carteira, venda, atribuição e isolamento sobre PostgreSQL", {timeout:85000}, async t=>{
  const dir=await mkdtemp(join(tmpdir(),"maximus-test-"));
  const dbPort=await freePort();
  const db=new EmbeddedPostgres({databaseDir:join(dir,"db"),port:dbPort,user:"postgres",password:"integration-test",persistent:false,onLog:()=>{},onError:()=>{}});
  await db.initialise();
  await db.start();
  t.after(async()=>{await db.stop();await rm(dir,{recursive:true,force:true});});
  const client=db.getPgClient();
  await client.connect();
  t.after(()=>client.end());
  await migrate(client);
  const secret=new Secret({size:20});
  const password="senha-forte-apenas-teste";
  const hash="salt."+scryptSync(password,"salt",64).toString("hex");
  await client.query("INSERT INTO users(email,name,password,platform,totp) VALUES('root@example.com','Admin', $1,true,$2)",[hash,secret.base32]);
  const port=await freePort();
  const base="http://127.0.0.1:"+port;
  const delivered=[];
  const mailServer=createHttpServer(async(req,res)=>{
    if(req.headers.authorization!=="Bearer chave-local-de-teste"){
      res.writeHead(401).end();
      return;
    }
    let raw="";
    for await(const chunk of req) raw+=chunk;
    const mail=JSON.parse(raw);
    if(mail.to[0]==="falha@example.com"){
      res.writeHead(503).end();
      return;
    }
    delivered.push(mail);
    res.writeHead(200,{"content-type":"application/json"}).end('{"id":"entrega-local"}');
  });
  await new Promise(resolve=>mailServer.listen(0,"127.0.0.1",resolve));
  t.after(()=>new Promise(resolve=>mailServer.close(resolve)));
  const mailCode=email=>{
    const message=delivered.findLast(mail=>mail.to[0]===email);
    assert.ok(message);
    assert.match(message.subject,/Maximus Prime/);
    assert.match(message.html,/10 minutos/);
    const value=message.text.match(/\b\d{6}\b/)?.[0];
    assert.ok(value);
    assert.ok(message.html.includes(value));
    return value;
  };
  const app=spawn(process.execPath,["node_modules/next/dist/bin/next","dev","--webpack","--hostname","127.0.0.1","--port",String(port)],{
    env:{...process.env,DATABASE_URL:`postgresql://postgres:integration-test@127.0.0.1:${dbPort}/postgres`,APP_ORIGIN:base,OPENAI_API_KEY:"",PROSPECT_API_URL:"",PROSPECT_API_KEY:"",PROSPECT_API_NAME:"",NEXT_TELEMETRY_DISABLED:"1",RESEND_API_KEY:"chave-local-de-teste",SIGNUP_EMAIL_FROM:"Maximus Prime <maximus@example.com>",SIGNUP_CODE_SECRET:"segredo-local-de-teste-com-32-caracteres",SIGNUP_MAIL_TEST_URL:"http://127.0.0.1:"+mailServer.address().port}
  });
  let logs="";
  app.stdout.on("data",chunk=>{logs+=chunk;});
  app.stderr.on("data",chunk=>{logs+=chunk;});
  t.after(()=>{app.kill("SIGTERM");});
  for(let attempt=0;attempt<80;attempt++){
    try { const ping=await fetch(base+"/api/session");if(ping.ok) break; } catch {}
    if(attempt===79) assert.fail(logs);
    await new Promise(resolve=>setTimeout(resolve,200));
  }
  async function request(path, data, cookie, status=200, headers={}){
    const res=await fetch(base+"/api/"+path,{method:data===undefined?"GET":"POST",headers:{...(cookie?{cookie}:{}),...(data===undefined?{}:{"content-type":"application/json"}),...headers},body:data===undefined?undefined:JSON.stringify(data)});
    const raw=await res.text();
    assert.equal(res.status,status,path+" "+raw+" "+logs.slice(-1500));
    return {data:res.headers.get("content-type")?.includes("json")?JSON.parse(raw):raw,cookie:res.headers.getSetCookie().find(value=>value.startsWith("maximus_session="))?.split(";")[0] || res.headers.getSetCookie().find(value=>value.startsWith("maximus_pending_signup="))?.split(";")[0]};
  }
  const code=()=>new TOTP({secret}).generate();
  const login=async(email,admin=true)=> (await request("login",{email,password,code:admin?code():undefined})).cookie;
  await request("login",{email:"root@example.com",password},null,401);
  const root=await login("root@example.com");
  const tenant=async(name,email)=>{
    const {data}=await request("companies",{name,email},root);
    await request("invite/"+data.invite,{name,password,secret:secret.base32,code:code()});
    return login(email);
  };
  const a=await tenant("Empresa A","a@example.com");
  const b=await tenant("Empresa B","b@example.com");
  await request("forms",{title:"Solicite um orçamento",description:"Campanha de teste",service:"Construção",campaign:"Instagram",confirmation:"Recebemos!",fields:{email:"required",phone:"optional",interest:"hidden"}},a);
  const f=(await request("forms",undefined,a)).data.forms[0];
  const page=await fetch(base+"/f/"+f.slug,{headers:{"User-Agent":"Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)"}});
  assert.equal(page.status,200);
  assert.match(await page.text(),/Solicite um orçamento/);
  const executablePath=process.env.CHROMIUM_BIN;
  let browser;
  if(executablePath){
    browser=await chromium.launch({executablePath,headless:true,args:["--no-sandbox"]});
    t.after(()=>browser.close());
    const mobile=await browser.newContext(devices["iPhone 13"]);
    const form=await mobile.newPage();
    await form.goto(base+"/f/"+f.slug+"?utm_source=instagram");
    await form.getByLabel("Nome").fill("Cliente A");
    await form.getByLabel("E-mail").fill("CLIENTE@example.com");
    await form.getByRole("button",{name:"Enviar solicitação"}).click();
    await form.getByText("Recebemos!",{exact:true}).waitFor();
    assert.equal(await form.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await mobile.close();
    t.diagnostic("Formulário enviado com sucesso no Chromium em viewport de iPhone.");
  }else{
    await request("public/"+f.slug,{name:"Cliente A",email:"CLIENTE@example.com",interest:"Campo oculto",utm:{utm_source:"instagram"}});
  }
  await request("public/"+f.slug,{name:"Cliente A de novo",email:"cliente@example.com",phone:"11987654321",utm:{utm_source:"google"}});
  await request("public/"+f.slug+"/teste",{name:"Lead de Teste",email:"teste@example.com"},a);
  const records=(await request("records",undefined,a)).data;
  const lead=records.leads.find(row=>!row.test);
  assert.equal(records.leads.length,2);
  assert.equal(lead.campaign,"Instagram");
  assert.equal(lead.utm.utm_source,"instagram");
  assert.equal(lead.interest,"Construção");
  assert.equal(lead.phone,"5511987654321");
  assert.equal(records.activities.find(x=>x.kind==="Novo contato").lead,lead.id);
  assert.deepEqual((await request("records",undefined,b)).data.leads,[]);
  assert.doesNotMatch((await request("export",undefined,b)).data,/Cliente A/);
  await request("activity/"+lead.id,{kind:"Atendimento",note:"Acesso cruzado"},b,403);
  await request("records",undefined,null,401);
  const {data:invite}=await request("team",{email:"vendedor@example.com",role:"vendedor"},a);
  await request("invite/"+invite.invite,{name:"Vendedor",password});
  const seller=await login("vendedor@example.com",false);
  const user=(await request("session",undefined,seller)).data.user;
  assert.deepEqual((await request("records",undefined,seller)).data.leads,[]);
  await request("assign/"+lead.id,{owner:user.id},a);
  const file={name:"proposta.txt",mime:"text/plain",content:Buffer.from("Proposta da empresa A").toString("base64")};
  const attachment=(await request("attachment/"+lead.id,file,seller)).data.id;
  assert.equal((await request("attachment/"+attachment,undefined,seller)).data,"Proposta da empresa A");
  await request("attachment/"+attachment,undefined,b,404);
  await request("attachment/"+lead.id,file,b,403);
  assert.equal((await request("records",undefined,b)).data.files.length,0);
  await request("activity/"+lead.id,{kind:"Atendimento",note:"Falamos por telefone."},seller);
  await request("task/"+lead.id,{title:"Enviar proposta",due:records.today+"T15:30"},seller);
  const op=records.opportunities.find(row=>row.lead===lead.id);
  const closed={amount:100000,entry:0,closed:records.today,key:randomUUID()};
  const {data:{sale}}=await request("close/"+op.id,closed,seller);
  const {data:{secret:hookSecret}}=await request("webhook",{},a);
  const payload={type:"payment",key:randomUUID(),data:{sale,amount:30000,paid:records.today}};
  const stamp=String(Math.floor(Date.now()/1000));
  const signature=createHmac("sha256",hookSecret).update(stamp+"."+JSON.stringify(payload)).digest("hex");
  const signed={"x-maximus-timestamp":stamp,"x-maximus-signature":signature};
  await request("hook/"+user.org,payload,null,200,signed);
  assert.equal((await request("hook/"+user.org,payload,null,200,signed)).data.duplicate,true);
  const metrics=async()=> (await request("dashboard",undefined,a)).data;
  let d=await metrics();
  assert.deepEqual([d.current.sold,d.current.received,d.current.pending,d.current.leads],[100000,30000,70000,1]);
  if(browser){
    const appPage=await browser.newPage({viewport:{width:1366,height:900}});
    await appPage.goto(base);
    await appPage.getByLabel("E-mail").fill("vendedor@example.com");
    await appPage.getByLabel("Senha").fill(password);
    await appPage.getByRole("button",{name:"Entrar",exact:true}).click();
    await appPage.getByRole("heading",{name:"Visão geral"}).waitFor();
    await appPage.getByRole("button",{name:/Valor vendido.*1.000,00/}).waitFor();
    await appPage.getByRole("button",{name:/Valor recebido.*300,00/}).waitFor();
    await appPage.getByRole("button",{name:/Valor vendido.*1.000,00/}).click();
    await appPage.getByRole("heading",{name:"Total de vendas registradas no CRM"}).waitFor();
    await appPage.getByRole("button",{name:"Cliente A",exact:true}).click();
    await appPage.getByRole("dialog",{name:"Cliente A"}).waitFor();
    await appPage.close();
    t.diagnostic("Login do vendedor, indicadores, lista de vendas e ficha verificados no Chromium.");
  }
  const signup={name:"Nova cliente",email:"nova@example.com",password,passwordConfirmation:password};
  await request("signup",{...signup,passwordConfirmation:"Outra senha"},null,400);
  const failedMail=await request("signup",{...signup,email:"falha@example.com"},null,503);
  assert.match(failedMail.data.error,/Não foi possível enviar o código/);
  assert.ok(failedMail.data.reference);
  assert.match(logs,/providerStatus: 503/);
  assert.doesNotMatch(logs,/falha@example.com|chave-local-de-teste|segredo-local-de-teste-com-32-caracteres/);
  await client.query("ALTER TABLE pending_signups RENAME TO pending_signups_before_migrate");
  try {
    const noMigration=await request("signup",{...signup,email:"migracao@example.com"},null,503);
    assert.match(noMigration.data.error,/banco de dados do cadastro ainda está sendo preparado/);
    assert.match(logs,/schema_not_ready/);
    assert.equal(delivered.some(mail=>mail.to[0]==="migracao@example.com"),false);
  } finally {
    await client.query("ALTER TABLE pending_signups_before_migrate RENAME TO pending_signups");
  }
  assert.equal((await client.query("SELECT 1 FROM pending_signups WHERE email='falha@example.com'")).rowCount,0);
  const {data:pendingInvite}=await request("team",{email:"convidado@example.com",role:"vendedor"},a);
  await request("signup",{...signup,email:"convidado@example.com"},null,409);
  assert.equal((await request("invite/"+pendingInvite.invite)).data.role,"vendedor");

  const retryEmail="retomar@example.com";
  const started=await request("signup",{...signup,email:retryEmail});
  const oldCode=mailCode(retryEmail);
  assert.equal((await request("signup",undefined,started.cookie)).data.pending.maskedEmail,"r***@e***.com");
  assert.equal((await request("session",undefined,started.cookie)).data.user,null);
  assert.equal((await client.query("SELECT 1 FROM users WHERE email=$1",[retryEmail])).rowCount,0);
  assert.ok(started.data.pending.resendAt-started.data.pending.serverNow<=60000);
  assert.ok(started.data.pending.expiresAt-started.data.pending.serverNow>599000);
  await request("records",undefined,started.cookie,401);
  await request("signup/resend",{},started.cookie,429);
  await client.query("UPDATE pending_signups SET code_expires=now()-interval '1 second',resend_at=now()-interval '1 second' WHERE email=$1",[retryEmail]);
  assert.match((await request("signup/verify",{code:oldCode},started.cookie,410)).data.error,/expirou/);
  const resent=await request("signup/resend",{},started.cookie);
  const newCode=mailCode(retryEmail);
  assert.notEqual(newCode,oldCode);
  await request("signup/verify",{code:oldCode},started.cookie,400);
  await request("signup/resend",{},started.cookie,429);
  const wrongCode=String((Number(newCode)+1)%1000000).padStart(6,"0");
  for(let i=0;i<4;i++) await request("signup/verify",{code:wrongCode},started.cookie,i===3?429:400);
  await request("signup/verify",{code:newCode},started.cookie,429);
  await client.query("UPDATE pending_signups SET resend_at=now()-interval '1 second' WHERE email=$1",[retryEmail]);
  const resumed=await request("signup",{...signup,email:retryEmail});
  assert.notEqual(resumed.cookie,resent.cookie);
  await request("signup/verify",{code:mailCode(retryEmail)},started.cookie,410);
  const confirmationCode=mailCode(retryEmail);
  const concurrent=await Promise.all([1,2].map(()=>fetch(base+"/api/signup/verify",{
    method:"POST",headers:{cookie:resumed.cookie,"content-type":"application/json"},
    body:JSON.stringify({code:confirmationCode})
  })));
  assert.deepEqual(concurrent.map(response=>response.status).sort(),[201,410]);
  const session=concurrent.find(response=>response.status===201).headers.getSetCookie()
    .find(value=>value.startsWith("maximus_session=")).split(";")[0];
  const verified={cookie:session};
  const {rows:[counts]}=await client.query(`SELECT count(DISTINCT u.id)::int AS users,count(m.org)::int AS workspaces
    FROM users u JOIN memberships m ON m.uid=u.id WHERE u.email=$1`,[retryEmail]);
  assert.deepEqual(counts,{users:1,workspaces:1});
  await request("signup/verify",{code:confirmationCode},resumed.cookie,410);
  assert.equal((await request("session",undefined,verified.cookie)).data.user.email,retryEmail);
  const cappedEmail="limite@example.com";
  const capped=await request("signup",{...signup,email:cappedEmail});
  await client.query("UPDATE pending_signups SET sends=8,resend_at=now()-interval '1 second' WHERE email=$1",[cappedEmail]);
  assert.match((await request("signup/resend",{},capped.cookie,429)).data.error,/Limite de envios/);
  assert.equal(delivered.filter(mail=>mail.to[0]===cappedEmail).length,1);
  await request("login",{email:retryEmail,password});
  await request("login",{email:"root@example.com",password},null,401);

  let newCookie;
  if(browser){
    const mobile=await browser.newContext(devices["iPhone 13"]);
    const access=await mobile.newPage();
    await access.goto(base);
    await access.getByRole("tab",{name:"Entrar",exact:true}).waitFor();
    await access.getByRole("button",{name:"Crie sua conta"}).click();
    const panel=access.getByRole("tabpanel",{name:"Criar conta"});
    async function fillSignup(email){
      await panel.getByLabel("Nome",{exact:true}).fill(signup.name);
      await panel.getByLabel("E-mail",{exact:true}).fill(email);
      await panel.getByLabel("Senha",{exact:true}).fill(password);
      await panel.getByLabel("Confirmar senha",{exact:true}).fill(password);
      await panel.getByRole("button",{name:"Criar minha conta",exact:true}).click();
    }
    await access.route("**/api/signup",async route=>{
      if(route.request().method()==="POST") assert.equal(await panel.getByRole("button",{name:"Enviando código…"}).isEnabled(),false);
      await route.continue();
    });
    await fillSignup("errado@example.com");
    await panel.getByText("Enviamos um código de verificação para seu e-mail",{exact:false}).waitFor();
    await panel.getByText("e***@e***.com",{exact:true}).waitFor();
    assert.equal(await panel.getByRole("button",{name:/Reenviar código/}).isEnabled(),false);
    await panel.getByRole("button",{name:"Corrigir e-mail"}).click();
    await fillSignup(signup.email);
    await panel.getByText("n***@e***.com",{exact:true}).waitFor();
    assert.equal((await client.query("SELECT 1 FROM pending_signups WHERE email='errado@example.com'")).rowCount,0);
    await access.reload();
    await access.getByRole("tab",{name:"Criar conta"}).click();
    await panel.getByText("n***@e***.com",{exact:true}).waitFor();
    const entered=mailCode(signup.email);
    await panel.getByLabel("Código de verificação").fill(entered);
    await panel.getByRole("button",{name:"Confirmar e-mail"}).click();
    await access.getByRole("heading",{name:"Visão geral",exact:true}).waitFor();
    const cookie=(await mobile.cookies()).find(cookie=>cookie.name==="maximus_session");
    assert.equal(cookie.httpOnly,true);
    newCookie=cookie.name+"="+cookie.value;
    await mobile.close();
    t.diagnostic("Cadastro móvel, correção de endereço, retomada e confirmação com entrega HTTP de teste verificados.");
  }else{
    const pendingSignup=await request("signup",signup);
    newCookie=(await request("signup/verify",{code:mailCode(signup.email)},pendingSignup.cookie,201)).cookie;
  }
  assert.equal((await client.query("SELECT 1 FROM users WHERE email=$1 AND email_verified_at IS NOT NULL",[signup.email])).rowCount,1);
  const newIdentity=(await request("session",undefined,newCookie)).data.user;
  assert.equal(newIdentity.role,"admin");
  assert.equal(newIdentity.platform,false);
  assert.notEqual(newIdentity.org,user.org);
  const fresh=(await request("records",undefined,newCookie)).data;
  assert.equal(fresh.stages.length,6);
  assert.deepEqual([fresh.leads,fresh.sales,fresh.files],[[],[],[]]);
  await request("companies",undefined,newCookie,404);
  await request("signup",signup,null,409);
  assert.equal((await request("records",undefined,a)).data.leads.some(x=>x.id===lead.id),true);
  await request("opportunity/"+op.id,{stage:records.stages[0].id},seller);
  await request("close/"+op.id,{...closed,entry:30000,key:randomUUID()},seller);
  assert.deepEqual([(await metrics()).current.sold,(await metrics()).current.received],[100000,30000]);
  await request("opportunity/"+lead.id+"/new",{},seller);
  const sellerRecords=(await request("records",undefined,seller)).data;
  assert.equal(sellerRecords.leads.length,1);
  assert.equal(sellerRecords.tasks.length,1);
  const op2=sellerRecords.opportunities.find(x=>x.id!==op.id);
  await request("close/"+op2.id,{...closed,amount:50000,key:randomUUID()},seller);
  d=await metrics();
  assert.deepEqual([d.current.closed,d.current.sold,d.current.conversion],[2,150000,1]);
  assert.equal((await request("assistant",undefined,a)).data.configured,false);
  const question={question:"Quanto vendemos em vendas neste mês?",from:d.from,to:d.to};
  assert.equal((await request("assistant",question,a)).data.sold,d.current.sold);
  assert.equal((await request("assistant",question,b)).data.sold,0);
  await request("assistant",{...question,question:"Escreva uma mensagem para um lead.",lead:lead.id},a,503);
  await request("payment/"+sale,{amount:-5000,paid:records.today,key:randomUUID()},seller);
  assert.equal((await metrics()).current.received,25000);
  await request("cancel/"+sale,{},a);
  d=await metrics();
  assert.deepEqual([d.current.sold,d.current.received],[50000,25000]);
  const task={kind:"tasks",ids:[lead.id],title:"Retomar conversa",due:d.to+"T14:00"};
  await request("assistant-action/preview",task,b,400);
  const preview=(await request("assistant-action/preview",task,seller)).data;
  assert.equal(preview.rows[0].name,"Cliente A");
  assert.equal((await request("records",undefined,seller)).data.tasks.length,1);
  await request("assistant-action/confirm",{id:preview.id,confirmed:true},b,400);
  await request("assistant-action/confirm",{id:preview.id,confirmed:true},seller);
  await request("assistant-action/confirm",{id:preview.id,confirmed:true},seller,400);
  assert.equal((await request("records",undefined,seller)).data.tasks.length,2);
  const csv="Nome;E-mail;Telefone\nSegundo contato;segundo@example.com;11999998888";
  assert.equal((await request("csv",{csv},a)).data.total,1);
  const csvImport={csv,mapping:{name:"Nome",email:"E-mail",phone:"Telefone"}};
  assert.equal((await request("csv",csvImport,a)).data.count,1);
  assert.equal((await request("csv",csvImport,a)).data.duplicate,true);
  assert.equal((await request("leads",{name:"Conflito",email:"cliente@example.com",phone:"11999998888"},a)).data.review,true);
  assert.equal((await request("records",undefined,a)).data.reviews.length,1);
  assert.equal((await request("prospecting",undefined,a)).data.configured,false);
  await request("team/"+user.id,{role:"vendedor",active:false},a);
  await request("records",undefined,seller,401);
  await request("attachment/"+attachment,undefined,seller,401);


});
