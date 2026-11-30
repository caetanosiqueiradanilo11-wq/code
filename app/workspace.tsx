"use client";
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ArrowDownToLine, ArrowUpRight, Bell, CalendarDays, ChartNoAxesCombined, Clock3, Columns3, DollarSign, ExternalLink, FileText, Funnel, LayoutGrid, Layers3, LogOut, Menu, Plus, Search, Settings, Sparkles, Target, Users, Wallet, X } from "lucide-react";

import SignupForm, { generateAuthenticatorSecret } from "./signup-form";

const nav=[["Visão geral",LayoutGrid],["Meu dia",CalendarDays],["Captação",Target],["Leads",Users],["Funil",Columns3],["Vendas",ChartNoAxesCombined],["Assistente",Sparkles],["Configurações",Settings]] as const;
type View=typeof nav[number][0];
type Row=Record<string,any>;
type User={id:string;name:string;email:string;role:"admin"|"gestor"|"vendedor"|null;org:string|null;company:string;timezone:string};
const brl=(n:number)=>new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"}).format(n/100);
const number=(n:number)=>new Intl.NumberFormat("pt-BR",{maximumFractionDigits:1}).format(n);
const formData=(e:FormEvent<HTMLFormElement>)=>{e.preventDefault();return Object.fromEntries(new FormData(e.currentTarget)) as Record<string,string>;};
const initial={files:[],leads:[],stages:[],opportunities:[],activities:[],tasks:[],sales:[],payments:[],reviews:[],today:""} as Record<string,any>;
const formDefaults={title:"Solicite um orçamento",description:"Conte como podemos ajudar. Nossa equipe entrará em contato.",service:"",campaign:"",confirmation:"Recebemos sua solicitação!",fields:{email:"required",phone:"optional",interest:"optional"}};
const zero={leads:0,open:0,closed:0,sold:0,received:0,pending:0,captured:0,ticket:0,conversion:0,days:0,rows:[],receipts:[]};

async function api(path:string,data?:unknown){
  const res=await fetch("/api/"+path,data===undefined?{cache:"no-store"}:{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
  const out=await res.json(); if(!res.ok) throw new Error(out.error||"Operação indisponível."); return out;
}
function Brand(){return <div className="brand"><span className="mark"><Layers3 size={19}/></span><span>Maximus <b>Leads</b></span></div>;}
function Empty({icon,text,children}:{icon?:ReactNode;text:string;children?:ReactNode}){return <div className="empty"><span className="empty-icon">{icon||<FileText size={20}/>}</span><strong>{text}</strong>{children}</div>;}
function Modal({title,onClose,children}:{title:string;onClose:()=>void;children:ReactNode}){return <div className="overlay" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}><section className="modal" role="dialog" aria-modal="true" aria-label={title}><header><h2>{title}</h2><button className="icon-btn" aria-label="Fechar" onClick={onClose}><X size={19}/></button></header>{children}</section></div>;}
function dateIn(value:unknown,zone:string){return value?new Intl.DateTimeFormat("sv-SE",{timeZone:zone}).format(new Date(String(value))):"";}
function dateLabel(value:unknown){return value?String(value).slice(0,10).split("-").reverse().join("/"):"—";}
function amount(text:string){return Math.round(Number(text.replace(",","."))*100);}

export default function Workspace(){
  const [user,setUser]=useState<User|null|undefined>(undefined);
  const [view,setView]=useState<View>("Visão geral");
  const [menu,setMenu]=useState(false);
  const [error,setError]=useState("");
  const [info,setInfo]=useState("");
  const [busy,setBusy]=useState(false);
  const [records,setRecords]=useState(initial);
  const [stats,setStats]=useState<Row|null>(null);
  const [forms,setForms]=useState<Row[]>([]);
  const [members,setMembers]=useState<Row[]>([]);
  const [companies,setCompanies]=useState<Row[]>([]);
  const [external,setExternal]=useState({ai:false,hook:false,prospect:false});
  const [dates,setDates]=useState({from:"",to:""});
  const [search,setSearch]=useState("");
  const [filters,setFilters]=useState({channel:"",campaign:"",stage:"",owner:"",tag:"",from:"",to:""});
  const [filterOpen,setFilterOpen]=useState(false);
  const [selected,setSelected]=useState("");
  const [modal,setModal]=useState<{kind:string;row?:Row;key?:string}>({kind:""});
  const [invite,setInvite]=useState("");
  const [answer,setAnswer]=useState<Row|null>(null);
  const [assistantKind,setAssistantKind]=useState("tasks");
  const [csv,setCsv]=useState({raw:"",headers:[] as string[],preview:[] as string[][],total:0});
  const [prospects,setProspects]=useState<Row|null>(null);
  const [prospectSelection,setProspectSelection]=useState<string[]>([]);
  const [group,setGroup]=useState("channel");
  const [mode,setMode]=useState("sold");
  const [whatsapp,setWhatsapp]=useState("");
  const [accessTab,setAccessTab]=useState<"login"|"signup">("login");
  const [loginOptions,setLoginOptions]=useState<Row[]>([]);
  const [inviteInfo,setInviteInfo]=useState<Row|null>(null);
  const [inviteToken,setInviteToken]=useState("");
  const [secret,setSecret]=useState("");

  const reload=useCallback(async()=>{
    if(!user) return;
    if(!user.org){setCompanies((await api("companies")).companies);return;}
    const [r,d,f,t,ai,hook,prospect]=await Promise.all([
      api("records"),api("dashboard?"+new URLSearchParams(Object.fromEntries(Object.entries(dates).filter(([,v])=>v)))),
      api("forms"),api("team"),api("assistant"),user.role==="admin"?api("webhook"):Promise.resolve({configured:false}),api("prospecting")]);
    setRecords(r);setStats(d);setForms(f.forms);setMembers(t.members);setExternal({ai:ai.configured,hook:hook.configured,prospect:prospect.configured});
  },[user,dates]);
  useEffect(()=>{
    const params=new URLSearchParams(location.search);
    const entry=params.get("view");
    if(nav.some(([name])=>name===entry)) setView(entry as View);
    if(params.get("from")&&params.get("to")) setDates({from:params.get("from")!,to:params.get("to")!});
    const key=params.get("convite");
    if(key){
      setInviteToken(key);
      setSecret(generateAuthenticatorSecret());
      api("invite/"+key).then(setInviteInfo).catch(e=>setError(e.message));
    }
    api("session").then(x=>setUser(x.user)).catch(e=>{setError(e.message);setUser(null);});
  },[]);
  useEffect(()=>{reload().catch(e=>setError(e.message));},[reload]);

  async function run(work:()=>Promise<unknown>,message="",refresh=true){
    setError("");setInfo("");setBusy(true);
    try{const result=await work();if(refresh)await reload();if(message)setInfo(message);return result;}
    catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  const go=(name:View)=>{setView(name);setMenu(false);setError("");setInfo("");setAnswer(null);};
  const open=(kind:string,row?:Row)=>{setError("");setInfo("");setModal({kind,row,key:crypto.randomUUID()});};
  const shut=()=>setModal({kind:""});
  const save=(path:string,data:unknown,message="Alterações salvas.")=>run(async()=>{const result=await api(path,data);shut();return result;},message);
  const staff=user?.role==="admin"||user?.role==="gestor";
  const admin=user?.role==="admin";
  const metrics=stats?.current||zero;
  const old=stats?.previous||zero;
  const titleMap:Record<View,string>={"Visão geral":"Visão geral","Meu dia":"Meu dia","Captação":"Captação","Leads":"Leads","Funil":"Funil","Vendas":"Vendas","Assistente":"Assistente","Configurações":"Configurações"};
  const subtitle:Record<View,string>={"Visão geral":"Acompanhe a captação, o atendimento e o desempenho das suas vendas.","Meu dia":"Priorize o atendimento e os retornos da sua carteira.","Captação":"Publique formulários e gerencie as origens dos seus leads.","Leads":"Encontre, organize e acompanhe seus contatos.","Funil":"Acompanhe suas oportunidades em cada etapa.","Vendas":"Consulte o faturamento, os recebimentos e a atribuição.","Assistente":"Faça perguntas sobre os dados disponíveis na sua carteira.","Configurações":"Gerencie a equipe, as etapas e as integrações da empresa."};
  const selectedLead=records.leads.find((x:Row)=>x.id===selected);
  const timezone=user?.timezone||"America/Sao_Paulo";
  const ownerName=(id:string)=>members.find(x=>x.id===id)?.name||"Sem responsável";
  const leadList=records.leads.filter((l:Row)=>{
    const created=dateIn(l.created,timezone);
    return (!search||[l.name,l.email,l.phone,l.interest].join(" ").toLowerCase().includes(search.toLowerCase()))&&
      (!filters.channel||l.channel===filters.channel)&&(!filters.campaign||l.campaign===filters.campaign)&&
      (!filters.owner||l.owner===filters.owner)&&(!filters.tag||l.tag===filters.tag)&&
      (!filters.from||created>=filters.from)&&(!filters.to||created<=filters.to)&&
      (!filters.stage||records.opportunities.some((o:Row)=>o.lead===l.id&&o.stage===filters.stage));
  });
  const drill=(kind:string)=>{setMode(kind);go("Vendas");};
  const change=(key:keyof typeof filters,value:string)=>setFilters(f=>({...f,[key]:value}));
  const notices=<>{error&&<p className="notice error" role="alert">{error}</p>}{info&&<p className="notice success" role="status">{info}</p>}</>;
  const submitLogin=(e:FormEvent<HTMLFormElement>)=>{
    const x=formData(e);
    run(async()=>{
      const out=await api("login",{email:x.email,password:x.password,code:x.code,org:x.org||undefined});
      if(out.options){setLoginOptions(out.options);return;}
      setUser((await api("session")).user);
    },"",false);
  };
  const changeAccessTab=(tab:"login"|"signup")=>{
    setAccessTab(tab);
    setError("");
    setInfo("");
  };
  if(user===undefined) return <div className="loading"><Brand/><p>Carregando…</p></div>;
  if(!user||inviteToken) return <main className="login-layout">
    <section className="login-hero"><Brand/><div className="hero-content">
      <div className="hero-lines"><span/><span/><span/><span/><span/><span/></div>
      <p className="eyebrow"><span/> CRM COMERCIAL</p><h1>Da primeira<br/>conversa à <em>venda.</em></h1><p>Organize seus contatos, acompanhe sua equipe e saiba de onde vem cada venda.</p>
    </div><div className="hero-footer">Uma plataforma Maximus Prime</div></section>
    <section className="login-side"><div className="login-form"><Brand/><h2>{inviteToken?"Aceitar convite":"Acesse sua conta"}</h2>
      <p>{inviteToken&&inviteInfo?inviteInfo.company+" · "+inviteInfo.email:accessTab==="signup"?"Crie sua conta e configure seu ambiente comercial.":"Entre para acessar seu ambiente comercial."}</p>
      {!inviteToken&&<div className="access-tabs" role="tablist" aria-label="Acesso à ferramenta" onKeyDown={e=>{
        if(!["ArrowLeft","ArrowRight","Home","End"].includes(e.key))return;
        e.preventDefault();
        const tab=e.key==="Home"?"login":e.key==="End"?"signup":accessTab==="login"?"signup":"login";
        changeAccessTab(tab);
        e.currentTarget.querySelector<HTMLButtonElement>("#access-tab-"+tab)?.focus();
      }}>
        {([["login","Entrar"],["signup","Criar conta"]] as const).map(([tab,label])=>
          <button type="button" role="tab" key={tab} id={"access-tab-"+tab} aria-controls={"access-panel-"+tab}
            aria-selected={accessTab===tab} tabIndex={accessTab===tab?0:-1} onClick={()=>changeAccessTab(tab)}>{label}</button>)}
      </div>}
      {notices}
      {inviteToken?inviteInfo&&<form className="stack" onSubmit={e=>{const x=formData(e);run(async()=>{
        await api("invite/"+inviteToken,{...x,secret:inviteInfo.role==="admin"?secret:undefined});
        setInviteToken("");history.replaceState(null,"","/");setUser(null);
      },"Convite aceito. Entre com sua conta.",false);}}>
        <label>Nome<input name="name" required/></label><label>Senha<input name="password" type="password" minLength={12} required/></label>
        {inviteInfo.role==="admin"&&<><p className="notice">Adicione esta chave de configuração ao seu aplicativo autenticador. Para uma conta existente com MFA, use o código da configuração atual.</p><code className="secret">{secret}</code><label>Código do autenticador<input name="code" inputMode="numeric" required/></label></>}
        <button className="primary" disabled={busy}>Ativar acesso <ArrowUpRight size={16}/></button>
      </form>:<>
      <div role="tabpanel" id="access-panel-login" aria-labelledby="access-tab-login" hidden={accessTab!=="login"}>
      <form className="stack" onSubmit={submitLogin}>
        <label>E-mail<input name="email" type="email" autoComplete="username" placeholder="voce@empresa.com.br" required/></label>
        <label>Senha<input name="password" type="password" autoComplete="current-password" placeholder="Sua senha" required/></label>
        {loginOptions.length>0&&<label>Empresa<select name="org" required>{loginOptions.map(o=><option key={o.id} value={o.id||"platform"}>{o.name}</option>)}</select></label>}
        <label>Código do autenticador <small>para administradores</small><input name="code" placeholder="000000" inputMode="numeric" autoComplete="one-time-code"/></label>
        <button className="primary" disabled={busy}>{busy?"Entrando…":"Entrar"} <ArrowUpRight size={16}/></button>
      </form>
      <p className="signup-shortcut">Primeira vez aqui? <button type="button" className="plain" onClick={()=>{
        changeAccessTab("signup");
        document.getElementById("access-tab-signup")?.focus();
      }}>Crie sua conta</button></p>
      </div>
      <div role="tabpanel" id="access-panel-signup" aria-labelledby="access-tab-signup" hidden={accessTab!=="signup"}>
        {accessTab==="signup"&&<SignupForm onSignup={async data=>{
          await api("signup",data);
          const {user:newUser}=await api("session");
          setAccessTab("login");
          go("Visão geral");
          setUser(newUser);
        }} />}
      </div>
      </>}</div></section></main>;

  const table=(rows:Row[])=><div className="table-wrap"><table><thead><tr><th>Nome</th><th>Origem</th><th>Responsável</th><th>Próxima ação</th></tr></thead><tbody>{rows.map(l=><tr key={l.id}><td><button className="plain strong" onClick={()=>setSelected(l.id)}>{l.name}</button>{l.test&&<span className="pill">Teste</span>}<small>{l.email||l.phone}</small></td><td>{l.channel}<small>{l.campaign}</small></td><td>{ownerName(l.owner)}</td><td>{dateLabel(dateIn(l.next,timezone))}</td></tr>)}</tbody></table></div>;
  const period=<section className="period"><CalendarDays size={17}/><label><span className="sr-only">Data inicial</span><input type="date" value={dates.from||stats?.from||""} onChange={e=>setDates(x=>({...x,from:e.target.value,to:x.to||stats?.to||""}))}/></label><span>–</span><label><span className="sr-only">Data final</span><input type="date" value={dates.to||stats?.to||""} onChange={e=>setDates(x=>({...x,to:e.target.value,from:x.from||stats?.from||""}))}/></label></section>;
  const captureAction=()=>admin?open("form"):go("Captação");
  const overview=()=>{
    const cards=[
      {key:"leads",label:"Leads captados",icon:Users,hint:"Data de captação",value:number(metrics.leads),click:()=>go("Leads")},
      {key:"open",label:"Oportunidades abertas",icon:Columns3,hint:"Criação da oportunidade",value:number(metrics.open),click:()=>go("Funil")},
      {key:"sold",label:"Valor vendido",icon:DollarSign,hint:"Data de fechamento",value:brl(metrics.sold),click:()=>drill("sold")},
      {key:"received",label:"Valor recebido",icon:Wallet,hint:"Data do pagamento · líquido",value:brl(metrics.received),click:()=>drill("received")},
    ];
    const series:Record<string,number>=Object.create(null);
    for(const r of metrics.rows)series[r.closed]=(series[r.closed]||0)+Number(r.amount);
    const max=Math.max(...Object.values(series),100);
    const bins=Object.entries(series).slice(0,12).reverse();
    return <><div className="metrics">{cards.map(({key,label,icon:Icon,hint,value,click})=><button className="metric card" key={key} onClick={click}>
      <div className="metric-top"><span className="metric-icon"><Icon size={18}/></span><ArrowUpRight size={15}/></div><span>{label}</span><strong>{value}</strong>
      <small>{hint} {old[key]!==metrics[key]&&<b className={metrics[key]>=old[key]?"green":"amber"}>{metrics[key]>=old[key]?"+":""}{key==="sold"||key==="received"?brl(metrics[key]-old[key]):number(metrics[key]-old[key])}</b>}</small>
    </button>)}</div>
    <div className="overview-grid">
      <section className="card panel sales-panel"><div className="section-head"><div><h2>Desempenho de vendas</h2><p>Vendas fechadas no período</p></div><button className="outline small-btn" onClick={()=>drill("sold")}>Ver vendas <ArrowUpRight size={14}/></button></div>
        <div className="graph"><div className="graph-scale"><span>{brl(max)}</span><span>{brl(max*.75)}</span><span>{brl(max*.5)}</span><span>{brl(max*.25)}</span><span>{brl(0)}</span></div><div className="graph-body"><div className="gridlines"><i/><i/><i/><i/><i/></div>
        {bins.length?<div className="bars">{bins.map(([d,v])=><button key={d} onClick={()=>drill("sold")} title={dateLabel(d)+" · "+brl(v)} style={{height:(v/max*100)+"%"}}/>)}</div>:<div className="graph-empty"><span className="empty-icon"><ChartNoAxesCombined size={19}/></span><strong>Nenhuma venda no período</strong></div>}</div></div>
        <div className="graph-footer"><span><i/> Valor vendido</span><span>{stats?dateLabel(stats.from)+" a "+dateLabel(stats.to):"Carregando período…"}</span></div>
      </section>
      <section className="card panel today-panel"><div className="section-head"><div><h2>Meu dia</h2><p>Seu próximo passo no atendimento</p></div><span className="metric-icon"><CalendarDays size={18}/></span></div>
        {[[Users,"Novos sem atendimento",records.leads.filter((l:Row)=>!l.contacted&&!l.test).length,""],[CalendarDays,"Retornos de hoje",records.tasks.filter((t:Row)=>!t.done&&dateIn(t.due,timezone)===records.today).length,""],[Clock3,"Tarefas atrasadas",records.tasks.filter((t:Row)=>!t.done&&dateIn(t.due,timezone)<records.today).length,"amber"]].map(([Icon,label,count,cls]:any)=><button key={label} className="queue-item" onClick={()=>go("Meu dia")}><span className={"metric-icon "+cls}><Icon size={16}/></span><span>{label}</span><strong className={cls}>{count}</strong></button>)}
        <button className="outline" onClick={()=>go("Meu dia")}>Abrir minha fila <ArrowUpRight size={15}/></button>
      </section>
    </div>
    <div className="overview-grid lower">
      <section className="card panel"><div className="section-head"><div><h2>Leads recentes</h2><p>Últimos contatos adicionados</p></div><button className="outline small-btn" onClick={()=>go("Leads")}>Ver leads <ArrowUpRight size={14}/></button></div>
      {records.leads.length?table(records.leads.slice(0,5)):<Empty icon={<Users size={20}/>} text="Nenhum lead por aqui ainda"/>}</section>
      <section className="card panel onboarding"><span className="metric-icon"><Funnel size={18}/></span><h2>{forms.length?"Seus formulários":"Capte seu primeiro lead"}</h2><p>{forms.length?"Compartilhe um link público ou faça um envio de teste.":"Crie um formulário e compartilhe o link com seus clientes."}</p><button className="primary" onClick={forms.length?()=>go("Captação"):captureAction}>{forms.length?"Gerenciar formulários":"Criar formulário"}<ArrowUpRight size={15}/></button></section>
    </div></>;
  };

  const daily=()=> <><section className="card panel"><h2>Novos sem atendimento</h2>{records.leads.some((l:Row)=>!l.contacted&&!l.test)?table(records.leads.filter((l:Row)=>!l.contacted&&!l.test)):<Empty text="Nenhum lead aguardando atendimento"/>}</section>
    {["Retornos de hoje","Tarefas atrasadas","Próximos retornos"].map((name,index)=>{const tasks=records.tasks.filter((t:Row)=>{
      const day=dateIn(t.due,timezone);return !t.done&&(index===0?day===records.today:index===1?day<records.today:day>records.today);
    });return <section key={name} className="card panel"><h2>{name}</h2>{tasks.length?tasks.map((t:Row)=><div key={t.id} className="line"><button className="plain strong" onClick={()=>setSelected(t.lead)}>{t.title} · {records.leads.find((l:Row)=>l.id===t.lead)?.name}</button><span>{dateLabel(dateIn(t.due,timezone))}</span><button className="outline small-btn" onClick={()=>save("task/"+t.id+"/done",{},"Tarefa concluída.")}>Concluir</button></div>):<Empty icon={<CalendarDays size={20}/>} text="Nenhuma tarefa pendente"/>}</section>;})}</>;

  const capture=()=> <><section className="card panel"><div className="section-head"><div><h2>Formulários de campanha</h2><p>Compartilhe o link público ou incorpore o formulário no seu site.</p></div>{admin&&<button className="primary" onClick={()=>open("form")}><Plus size={17}/> Criar formulário</button>}</div>
    {forms.length?forms.map(f=><div className="line wrap" key={f.id}><div className="grow"><strong>{f.title}</strong><small>{f.campaign||"Sem campanha"}</small></div><span className={"pill "+(f.published?"green":"")}>{f.published?"Publicado":"Pausado"}</span>
      {f.published&&<><a className="outline small-btn" href={"/f/"+f.slug} target="_blank">Abrir <ExternalLink size={14}/></a><button className="outline small-btn" onClick={()=>open("embed",f)}>Link e incorporação</button>{admin&&<a className="outline small-btn" href={"/f/"+f.slug+"?teste=1"} target="_blank">Testar</a>}</>}
      {admin&&<><button className="outline small-btn" onClick={()=>open("form",f)}>Editar</button><button className="outline small-btn" onClick={()=>save("forms/"+f.id,{published:!f.published})}>{f.published?"Pausar":"Publicar"}</button></>}
    </div>):<Empty icon={<FileText size={20}/>} text="Nenhum formulário publicado">{admin&&<button className="outline" onClick={()=>open("form")}>Criar primeiro formulário</button>}</Empty>}</section>
    <section className="card panel"><div className="section-head"><div><h2>Prospecção de empresas</h2><p>Pesquise empresas por segmento, cidade e estado.</p></div><span className="pill">{external.prospect?"Conectado":"Sem conexão"}</span></div>
      <p className="notice">{external.prospect?"Empresas prospectadas são distintas de contatos que solicitaram atendimento.":"A busca ficará disponível quando uma fonte autorizada de dados empresariais for conectada."}</p>
      {staff&&<form className="inline" onSubmit={e=>{const x=formData(e);run(async()=>{
        const filters={segment:x.segment,city:x.city,state:x.state.toUpperCase()};
        setProspects({...await api("prospecting",{filters}),filters});setProspectSelection([]);
      },"",false);}}><label>Segmento<input name="segment" disabled={!external.prospect} required placeholder="Construção civil"/></label>
      <label>Cidade<input name="city" disabled={!external.prospect} required placeholder="São Paulo"/></label><label>Estado<input name="state" disabled={!external.prospect} required minLength={2} maxLength={2} placeholder="SP"/></label>
      <button className="outline" disabled={!external.prospect||busy}><Search size={16}/> Buscar</button></form>}
      {prospects&&<><p className="muted">{prospects.provider} · Consulta de {dateLabel(dateIn(prospects.queried,timezone))}</p>
        {prospects.rows.length?prospects.rows.map((row:Row)=><div className="line" key={row.id}><input className="check" type="checkbox" aria-label={"Selecionar "+row.name} disabled={row.existing||!row.email&&!row.phone} checked={prospectSelection.includes(row.id)} onChange={e=>setProspectSelection(s=>e.target.checked?[...s,row.id]:s.filter(id=>id!==row.id))}/><div className="grow"><strong>{row.name}</strong><small>{[row.email,row.phone].filter(Boolean).join(" · ")||"Sem contato comercial"}</small></div>{row.existing&&<span className="pill">Já existe no CRM</span>}</div>):<Empty text="Nenhuma empresa encontrada"/>}
        <button className="primary" disabled={!prospectSelection.length||busy} onClick={()=>run(async()=>{
          const out=await api("prospecting",{filters:prospects.filters,selected:prospectSelection});setProspects(null);setProspectSelection([]);setInfo(`${out.imported} empresa(s) importada(s) · ${out.reviews} para revisão.`);
        })}>Importar selecionadas ({prospectSelection.length})</button></>}</section>
    {staff&&<section className="card panel"><div className="section-head"><div><h2>Outras entradas</h2><p>Cadastre contatos manualmente ou importe uma planilha.</p></div><div className="inline"><button className="outline" onClick={()=>open("manual")}>Cadastro manual</button><button className="outline" onClick={()=>{setCsv({raw:"",headers:[],preview:[],total:0});open("csv");}}>Importar CSV</button></div></div></section>}</>;

  function leadFilters(){return <div className="card toolbar"><label className="search"><Search size={17}/><input placeholder="Buscar por nome, e-mail ou telefone" value={search} onChange={e=>setSearch(e.target.value)}/></label><button className="outline" onClick={()=>setFilterOpen(v=>!v)}><Funnel size={16}/> Filtros</button>{filterOpen&&<div className="filter-fields">
    {[["channel","Origem"],["campaign","Campanha"],["tag","Etiqueta"]].map(([key,label])=><label key={key}>{label}<select value={filters[key as keyof typeof filters]} onChange={e=>change(key as keyof typeof filters,e.target.value)}><option value="">Todas</option>{[...new Set(records.leads.map((r:Row)=>String(r[key]||"")).filter(Boolean))].map((x:any)=><option key={x}>{x}</option>)}</select></label>)}
    <label>Etapa<select value={filters.stage} onChange={e=>change("stage",e.target.value)}><option value="">Todas</option>{records.stages.map((st:Row)=><option key={st.id} value={st.id}>{st.name}</option>)}</select></label>
    <label>Vendedor<select value={filters.owner} onChange={e=>change("owner",e.target.value)}><option value="">Todos</option>{members.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
    <label>De<input type="date" value={filters.from} onChange={e=>change("from",e.target.value)}/></label><label>Até<input type="date" value={filters.to} onChange={e=>change("to",e.target.value)}/></label>
  </div>}</div>;}
  const leads=()=> <>{leadFilters()}<section className="card panel"><div className="section-head"><h2>Contatos <span className="pill">{leadList.length}</span></h2><a className="outline small-btn" href="/api/export"><ArrowDownToLine size={15}/> Exportar CSV</a></div>{leadList.length?table(leadList):<Empty icon={<Users size={20}/>} text="Nenhum lead encontrado"/>}</section>
    {staff&&records.reviews.length>0&&<section className="card panel"><h2>Duplicidades para revisão</h2>{records.reviews.map((r:Row)=><div className="line wrap" key={r.id}><div className="grow"><strong>{r.details.name}</strong><small>{r.details.email} · {r.details.phone}</small></div>{r.details.matches.map((match:string)=><button key={match} className="outline small-btn" onClick={()=>setSelected(match)}>{records.leads.find((l:Row)=>l.id===match)?.name||"Ver contato"}</button>)}<button className="outline" onClick={()=>open("review",r)}>Descartar entrada</button></div>)}</section>}</>;
  const funnel=()=> <>{leadFilters()}<div className="kanban">{records.stages.map((st:Row)=>{
    const items=records.opportunities.filter((o:Row)=>o.stage===st.id&&leadList.some((l:Row)=>l.id===o.lead));
    return <section key={st.id} className="kanban-col" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();const op=records.opportunities.find((o:Row)=>o.id===e.dataTransfer.getData("text/plain"));if(!op||op.stage===st.id)return;if(st.kind==="won")open("close",op);else if(st.kind==="lost")open("loss",{...op,target:st.id});else save("opportunity/"+op.id,{stage:st.id});}}>
      <header><span className={"stage-dot "+st.kind}/><strong>{st.name}</strong><span className="pill">{items.length}</span></header>
      {items.length?items.map((o:Row)=>{const l=leadList.find((lead:Row)=>lead.id===o.lead);return <button draggable onDragStart={e=>e.dataTransfer.setData("text/plain",o.id)} key={o.id} className="kanban-item" onClick={()=>setSelected(l.id)}><strong>{l.name}</strong><small>{l.interest||l.channel}</small><small>{ownerName(l.owner)}</small></button>;}):<p>Nenhuma oportunidade</p>}
    </section>;
  })}</div></>;
  const sales=()=>{
    const rows:Row[]=mode==="received"?metrics.receipts:mode==="captured"?metrics.rows.filter((r:Row)=>["Formulário","Webhook"].includes(r.channel)):metrics.rows;
    const totals:Record<string,number>=Object.create(null);
    for(const row of metrics.rows){const key=group==="owner"?ownerName(row.owner):row[group]||"Não informado";totals[key]=(totals[key]||0)+Number(row.amount);}
    return <><div className="metrics">{[["sold","Valor vendido",metrics.sold,"Data de fechamento"],["received","Valor recebido líquido",metrics.received,"Data do pagamento"],["pending","Saldo a receber",metrics.pending,"Vendas do período, até a data final"],["captured","Vendas de leads captados",metrics.captured,"Formulário e webhook"]].map(([key,label,n,hint])=><button key={key} className={"metric card "+(mode===key?"active-metric":"")} onClick={()=>setMode(String(key))}><span>{label}</span><strong>{brl(Number(n))}</strong><small>{hint}</small></button>)}</div>
    <section className="card panel"><div className="section-head"><div><h2>{mode==="received"?"Recebimentos e estornos":mode==="captured"?"Vendas de leads captados pela plataforma":mode==="pending"?"Saldo por venda":"Total de vendas registradas no CRM"}</h2><p>Atribuição pela primeira origem registrada no contato.</p></div><span className="pill">{rows.length} registros</span></div>
      {rows.length?<div className="table-wrap"><table><thead><tr><th>Contato</th><th>Data</th><th>{mode==="received"?"Lançamento":"Primeira origem"}</th><th>Valor</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td><button className="plain strong" onClick={()=>{const sale=records.sales.find((s:Row)=>s.id===(r.sale||r.id));if(sale)setSelected(sale.lead);}}>{r.name}</button></td><td>{dateLabel(r.paid||r.closed)}</td><td>{r.channel||r.source}</td><td>{brl(mode==="pending"?Number(r.amount)-Number(r.paid):Number(r.amount))}</td></tr>)}</tbody></table></div>:<Empty icon={<DollarSign size={19}/>} text="Nenhum lançamento no período"/>}</section>
    <div className="overview-grid"><section className="card panel"><h2>Indicadores do período</h2>{[["Vendas fechadas",number(metrics.closed),number(old.closed)],["Ticket médio",brl(metrics.ticket),brl(old.ticket)],["Conversão dos leads captados",number(metrics.conversion*100)+"%",number(old.conversion*100)+"%"],["Tempo médio até o fechamento",number(metrics.days)+" dias",number(old.days)+" dias"]].map(([label,value,prev])=><div className="line" key={label}><span className="grow">{label}</span><strong>{value}</strong><small>Anterior {prev}</small></div>)}<p className="muted">A conversão conta cada lead captado uma vez, quando há venda até o fim do período.</p></section>
    <section className="card panel"><div className="section-head"><h2>Resultados por origem</h2><select aria-label="Agrupar por" value={group} onChange={e=>setGroup(e.target.value)}><option value="channel">Canal</option><option value="campaign">Campanha</option><option value="form">Formulário</option><option value="owner">Vendedor</option></select></div>{Object.keys(totals).length?Object.entries(totals).map(([label,n])=><button className="line plain group-row" key={label} onClick={()=>open("group",{label,entries:metrics.rows.filter((r:Row)=>(group==="owner"?ownerName(r.owner):r[group]||"Não informado")===label)})}><span>{label}</span><strong>{brl(n)}</strong></button>):<Empty text="Nenhuma venda atribuída"/>}</section></div></>;
  };
  const assistant=(lead?:Row)=> <section className="card panel assistant-panel"><span className="metric-icon"><Sparkles size={19}/></span><h2>{lead?"Assistente do lead":"Assistente comercial"}</h2>
    {!external.ai&&<p className="notice">IA sem configuração. A consulta direta de vendas está disponível.</p>}<>
      <form className="stack" onSubmit={e=>{const x=formData(e);run(async()=>setAnswer(await api("assistant",{question:x.question,lead:lead?.id,from:stats?.from,to:stats?.to})),"",false);}}><label>Sua pergunta<textarea name="question" maxLength={300} required placeholder="Qual campanha gerou mais vendas neste mês?"/></label><button className="primary" disabled={busy}><Sparkles size={16}/> Consultar</button></form>
      {answer&&<div className="answer"><p>{answer.answer}</p><small>Período {dateLabel(answer.from)} a {dateLabel(answer.to)}</small>{answer.link&&<a href={answer.link} className="outline small-btn">Abrir registros</a>}{answer.records?.map((r:Row)=><button className="outline small-btn" key={r.id} onClick={()=>setSelected(r.id)}>Abrir {r.name}</button>)}</div>}</>
    {records.leads.length>0&&<details className="assistant-actions"><summary>Preparar ação comercial</summary>
      <form className="stack" onSubmit={e=>{
        e.preventDefault();
        const data=new FormData(e.currentTarget);
        const action=assistantKind==="tasks"?{kind:assistantKind,ids:data.getAll("target"),title:data.get("title"),due:data.get("due")}:{kind:assistantKind,ids:data.getAll("target"),stage:data.get("stage")};
        run(async()=>open("assistant-preview",await api("assistant-action/preview",action)),"",false);
      }}>
        <label>Ação<select value={assistantKind} onChange={e=>setAssistantKind(e.target.value)}><option value="tasks">Criar tarefas em lote</option><option value="move">Mover oportunidades</option></select></label>
        {assistantKind==="tasks"?<><label>Título da tarefa<input name="title" required/></label><label>Data e hora<input type="datetime-local" name="due" required/></label></>:<label>Etapa de destino<select name="stage" required>{records.stages.filter((s:Row)=>s.kind==="open").map((s:Row)=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
        <label>Registros (selecione um ou mais)<select name="target" multiple required size={4} key={assistantKind}>
          {assistantKind==="tasks"?records.leads.filter((l:Row)=>!lead||l.id===lead.id).map((l:Row)=><option key={l.id} value={l.id}>{l.name}</option>):records.opportunities.filter((o:Row)=>!lead||o.lead===lead.id).map((o:Row)=><option key={o.id} value={o.id}>{records.leads.find((l:Row)=>l.id===o.lead)?.name} · {records.stages.find((s:Row)=>s.id===o.stage)?.name}</option>)}
        </select></label><button className="outline" disabled={busy}>Gerar prévia</button>
      </form></details>}
  </section>;
  const settings=()=> <><section className="card panel"><div className="section-head"><div><h2>Equipe</h2><p>Gerencie o acesso e as funções da sua empresa.</p></div>{admin&&<button className="primary" onClick={()=>open("invite")}><Plus size={16}/> Convidar</button>}</div>
    {members.map(m=><div className="line" key={m.id}><div className="avatar">{m.name.slice(0,2).toUpperCase()}</div><strong className="grow">{m.name}</strong><span className="pill">{m.role}</span><span>{m.active?"Ativo":"Suspenso"}</span>{admin&&m.id!==user.id&&<button className="outline small-btn" onClick={()=>open("member",m)}>Editar</button>}</div>)}</section>
    {admin&&<><section className="card panel"><div className="section-head"><h2>Etapas do funil</h2><button className="outline" onClick={()=>open("stage")}><Plus size={16}/> Nova etapa</button></div>{records.stages.map((st:Row)=><div className="line" key={st.id}><strong className="grow">{st.name}</strong><button className="outline small-btn" onClick={()=>open("stage",st)}>Editar</button></div>)}</section>
    <section className="card panel"><div className="section-head"><h2>Webhook de entrada</h2><span className="pill">{external.hook?"Configurado":"Sem chave"}</span></div><p className="muted">Receba leads e pagamentos com assinatura HMAC e chave idempotente.</p><code className="secret">{"/api/hook/"+user.org}</code><button className="outline" onClick={()=>open("hook")}>{external.hook?"Substituir chave":"Gerar chave"}</button></section></>}
  </>;
  const modalRow=modal.row;
  const simpleForm=(fields:ReactNode,submit:(x:Record<string,string>)=>void,label="Salvar")=><form className="stack" onSubmit={e=>submit(formData(e))}>{fields}<button className="primary" disabled={busy}>{busy?"Salvando…":label}</button></form>;
  const ownerOptions=members.filter(m=>m.active).map(m=><option key={m.id} value={m.id}>{m.name}</option>);
  const handleInvite=async(path:string,x:Row)=>{await run(async()=>{const out=await api(path,x);setInvite(location.origin+"/?convite="+out.invite);setModal({kind:"invite-link"});},"Convite gerado.");};
  const detail=selectedLead&& <Modal title={selectedLead.name} onClose={()=>{setSelected("");setAnswer(null);}}>
      <div className="detail-grid"><div><small>Contato</small><p>{[selectedLead.email,selectedLead.phone].filter(Boolean).join(" · ")||"—"}</p></div><div><small>Primeira origem</small><p>{selectedLead.channel}{selectedLead.campaign?" · "+selectedLead.campaign:""}</p></div>
      <div><small>Serviço de interesse</small><p>{selectedLead.interest||"—"}</p></div><div><small>Responsável</small><p>{ownerName(selectedLead.owner)}</p></div>
      <div><small>Próxima ação</small><p>{dateLabel(dateIn(selectedLead.next,timezone))}</p></div><div><small>Página de entrada</small><p>{selectedLead.landing||"—"}</p></div></div>
      {selectedLead.test&&<p className="notice">Lead de teste · excluído dos indicadores.</p>}
      {Object.keys(selectedLead.utm||{}).length>0&&<div className="inline">{Object.entries(selectedLead.utm).map(([k,v])=><span className="pill" key={k}>{k} · {String(v)}</span>)}</div>}
      <div className="inline detail-actions">
        {selectedLead.phone&&selectedLead.contact_allowed&&<button className="primary" onClick={()=>{setWhatsapp("Olá, "+selectedLead.name+"! Tudo bem?");open("whatsapp",selectedLead);}}>WhatsApp <ExternalLink size={15}/></button>}
        <button className="outline" onClick={()=>open("activity",selectedLead)}>Registrar atividade</button><button className="outline" onClick={()=>open("task",selectedLead)}>Agendar retorno</button>
        {staff&&<button className="outline" onClick={()=>open("assign",selectedLead)}>Atribuir</button>}<button className="outline" onClick={()=>open("preferences",selectedLead)}>Preferências</button>{admin&&<button className="outline" onClick={()=>open("delete",selectedLead)}>Excluir dados pessoais</button>}
      </div>
      <div className="section-head"><h3>Oportunidades</h3><button className="outline small-btn" onClick={()=>save("opportunity/"+selectedLead.id+"/new",{})}><Plus size={15}/> Nova oportunidade</button></div>
      {records.opportunities.filter((o:Row)=>o.lead===selectedLead.id).map((o:Row)=>{
        const sale=records.sales.find((x:Row)=>x.opportunity===o.id);
        return <div className="opportunity" key={o.id}><div className="inline"><select aria-label="Etapa da oportunidade" value={o.stage} onChange={e=>{
          const st=records.stages.find((s:Row)=>s.id===e.target.value);
          if(st.kind==="won")open("close",o);
          else if(st.kind==="lost")open("loss",{...o,target:st.id});
          else save("opportunity/"+o.id,{stage:st.id});
        }}>{records.stages.map((st:Row)=><option value={st.id} key={st.id}>{st.name}</option>)}</select>{!sale&&<button className="primary small-btn" onClick={()=>open("close",o)}>Registrar venda</button>}</div>
        {o.loss&&<p className="muted">{o.loss}</p>}
        {sale&&<><div className="line wrap"><strong className="grow">{brl(Number(sale.amount))} · {sale.cancelled?"Cancelada":"Venda registrada"}</strong><small>{sale.source} · {dateLabel(sale.closed)}</small><button className="outline small-btn" onClick={()=>open("payment",sale)}>Pagamento ou estorno</button>{staff&&!sale.cancelled&&<button className="outline small-btn" onClick={()=>open("cancel",sale)}>Cancelar</button>}</div>
        {records.payments.filter((p:Row)=>p.sale===sale.id).map((p:Row)=><div className="line" key={p.id}><span className="grow">{Number(p.amount)<0?"Estorno":"Pagamento"} · {dateLabel(p.paid)} · {p.source}</span><strong>{brl(Number(p.amount))}</strong></div>)}</>}
        </div>;
      })}
      <h3>Histórico e tarefas</h3>
      {records.tasks.filter((t:Row)=>t.lead===selected).map((t:Row)=><div className="line" key={t.id}><span className="grow">{t.title} · {dateLabel(dateIn(t.due,timezone))}</span>{t.done?<span className="pill">Concluída</span>:<button className="outline small-btn" onClick={()=>save("task/"+t.id+"/done",{})}>Concluir</button>}</div>)}
      {records.activities.filter((a:Row)=>a.lead===selected).map((a:Row)=><div className="line" key={a.id}><div className="grow"><strong>{a.kind}</strong><small>{a.note}</small></div><small>{dateLabel(dateIn(a.created,timezone))} · {a.actor?ownerName(a.actor):"Sistema"}</small></div>)}
      <div className="section-head"><h3>Anexos</h3><button className="outline small-btn" onClick={()=>open("attachment",selectedLead)}><Plus size={15}/> Anexar arquivo</button></div>
      {records.files.filter((f:Row)=>f.lead===selected).map((f:Row)=><div className="line" key={f.id}><strong className="grow">{f.name}</strong><a className="outline small-btn" href={"/api/attachment/"+f.id}>Baixar</a>{staff&&<button className="outline small-btn" onClick={()=>open("attachment-delete",f)}>Excluir</button>}</div>)}
      {assistant(selectedLead)}
    </Modal>;
  const headers:Record<string,string>={form:modalRow?"Editar formulário":"Publicar formulário",embed:"Link e incorporação",manual:"Cadastrar lead",csv:"Importar CSV",company:"Cadastrar empresa",invite:"Convidar membro","invite-link":"Link do convite",stage:"Configurar etapa",member:"Editar acesso",close:"Registrar venda",payment:"Registrar pagamento ou estorno",cancel:"Cancelar venda",activity:"Registrar atividade",task:"Agendar retorno",assign:"Atribuir responsável",loss:"Registrar perda",preferences:"Preferências de contato",whatsapp:"Abrir no WhatsApp",review:"Revisar possível duplicidade",delete:"Excluir dados pessoais",attachment:"Anexar arquivo","attachment-delete":"Excluir anexo","assistant-preview":"Confirmar ação do assistente",hook:"Gerar chave do webhook","hook-key":"Chave do webhook",group:modalRow?.label||"Vendas"};
  let modalContent:ReactNode=null;
  const inviteFields=<><label>E-mail<input type="email" name="email" required/></label><label>Função<select name="role"><option value="vendedor">Vendedor</option><option value="gestor">Gestor comercial</option><option value="admin">Administrador</option></select></label></>;
  const confirm=(text:string,action:()=>void,label:string)=><div className="stack"><p>{text}</p><button className="primary" onClick={action} disabled={busy}>{label}</button></div>;
  switch(modal.kind){
    case "company": modalContent=simpleForm(<><label>Nome da empresa<input name="name" required/></label><label>E-mail do primeiro administrador<input type="email" name="email" required/></label><label>Fuso horário<input name="timezone" defaultValue="America/Sao_Paulo" required/></label></>,x=>handleInvite("companies",x),"Cadastrar e gerar convite"); break;
    case "invite": modalContent=simpleForm(inviteFields,x=>handleInvite("team",x),"Gerar convite");break;
    case "invite-link":modalContent=<div className="stack"><p>Copie e envie o link ao destinatário. O convite expira em 72 horas.</p><input value={invite} readOnly/><button className="primary" onClick={()=>run(()=>navigator.clipboard.writeText(invite),"Link copiado.",false)}>Copiar link</button></div>;break;
    case "form": {
      const f=modalRow||formDefaults;
      modalContent=simpleForm(<><label>Título<input name="title" defaultValue={f.title} required/></label><label>Descrição<textarea name="description" defaultValue={f.description}/></label>
        <div className="inline"><label>Serviço de interesse<input name="service" defaultValue={f.service}/></label><label>Campanha<input name="campaign" defaultValue={f.campaign}/></label></div>
        <div className="inline">{[["email","E-mail"],["phone","Telefone"],["interest","Interesse"]].map(([key,label])=><label key={key}>{label}<select name={key} defaultValue={f.fields[key]}><option value="hidden">Oculto</option><option value="optional">Opcional</option><option value="required">Obrigatório</option></select></label>)}</div>
        <label>Mensagem de confirmação<textarea name="confirmation" defaultValue={f.confirmation} required/></label></>,x=>save("forms"+(modalRow?"/"+modalRow.id:""),{...x,fields:{email:x.email,phone:x.phone,interest:x.interest}},"Formulário salvo. O link e o teste estão em Captação."),modalRow?"Salvar":"Publicar formulário");break;
    }
    case "embed": {
      const url=location.origin+"/f/"+modalRow?.slug;
      modalContent=<div className="stack"><label>Link público<input readOnly value={url}/></label><label>Código para o site<textarea readOnly value={'<iframe src="'+url+'" title="Formulário de contato" width="100%" height="640" style="border:0"></iframe>'}/></label><button className="primary" onClick={()=>run(()=>navigator.clipboard.writeText(url),"Link copiado.",false)}>Copiar link</button></div>;break;
    }
    case "manual":modalContent=simpleForm(<><label>Nome<input name="name" required/></label><div className="inline"><label>E-mail<input name="email" type="email"/></label><label>Telefone<input name="phone" type="tel"/></label></div><label>Interesse<input name="interest"/></label><label>Campanha informada<input name="campaign"/></label></>,x=>run(async()=>{const out=await api("leads",x);shut();if(out.id)setSelected(out.id);if(out.review)setInfo("Entrada encaminhada para revisão.");}),"Cadastrar lead");break;
    case "csv":modalContent=<div className="stack">{csv.headers.length?<><p>{csv.total} linhas. Confira a prévia e associe as colunas.</p><div className="table-wrap"><table><thead><tr>{csv.headers.map((h,i)=><th key={i}>{h}</th>)}</tr></thead><tbody>{csv.preview.map((r,i)=><tr key={i}>{r.map((v,j)=><td key={j}>{v}</td>)}</tr>)}</tbody></table></div>
      {simpleForm(<>{[["name","Nome"],["email","E-mail"],["phone","Telefone"],["interest","Interesse"],["campaign","Campanha"]].map(([key,label])=><label key={key}>{label}<select name={key} required={key==="name"} defaultValue={csv.headers.find(h=>h.toLowerCase()===label.toLowerCase())||""}><option value="">Selecionar</option>{csv.headers.map((h,i)=><option key={i}>{h}</option>)}</select></label>)}</>,x=>run(async()=>{
        const result=await api("csv",{csv:csv.raw,mapping:Object.fromEntries(Object.entries(x).filter(([,v])=>v))});shut();setInfo(result.duplicate?"Este CSV já foi processado.":`${result.count} entradas processadas · ${result.reviews} para revisão.`);
      }),"Confirmar importação")}</>:<label>Arquivo CSV<input type="file" accept=".csv,text/csv" onChange={e=>{const file=e.target.files?.[0];if(!file)return;run(async()=>{if(file.size>950000)throw Error("Use um arquivo de até 950 KB.");const raw=await file.text();const result=await api("csv",{csv:raw});setCsv({raw,...result});},"",false);}}/></label>}</div>;break;
    case "stage":modalContent=simpleForm(<><label>Nome<input name="name" defaultValue={modalRow?.name} required/></label><label>Posição<input type="number" min="0" max="999" name="rank" defaultValue={modalRow?.rank??records.stages.length} required/></label></>,x=>save("stage-config"+(modalRow?"/"+modalRow.id:""),{name:x.name,rank:Number(x.rank)}));break;
    case "member":modalContent=simpleForm(<><label>Função<select name="role" defaultValue={modalRow?.role}><option value="vendedor">Vendedor</option><option value="gestor">Gestor comercial</option><option value="admin">Administrador</option></select></label><label>Status<select name="active" defaultValue={String(modalRow?.active)}><option value="true">Ativo</option><option value="false">Suspenso</option></select></label></>,x=>save("team/"+modalRow?.id,{role:x.role,active:x.active==="true"}));break;
    case "close":modalContent=simpleForm(<><label>Valor final em reais<input type="number" min=".01" step=".01" name="amount" required/></label><label>Data do fechamento<input name="closed" type="date" defaultValue={records.today} required/></label><label>Responsável<select name="owner" defaultValue={staff?(modalRow?.owner||user.id):user.id} disabled={!staff}>{ownerOptions}</select></label><label>Entrada recebida em reais<input type="number" min="0" step=".01" name="entry"/></label></>,x=>save("close/"+modalRow?.id,{amount:amount(x.amount),entry:amount(x.entry),closed:x.closed,owner:x.owner||undefined,key:modal.key},"Venda registrada."),"Confirmar venda");break;
    case "payment":modalContent=simpleForm(<><label>Tipo<select name="type"><option value="payment">Pagamento</option><option value="refund">Estorno</option></select></label><label>Valor em reais<input type="number" min=".01" step=".01" name="amount" required/></label><label>Data<input name="paid" type="date" defaultValue={records.today} required/></label></>,x=>save("payment/"+modalRow?.id,{amount:amount(x.amount)*(x.type==="refund"?-1:1),paid:x.paid,key:modal.key},"Lançamento registrado."));break;
    case "cancel":modalContent=confirm("A venda sai do valor vendido. Registre um estorno para refletir uma devolução no valor recebido.",()=>save("cancel/"+modalRow?.id,{}),"Confirmar cancelamento");break;
    case "activity":modalContent=simpleForm(<><label>Tipo<select name="kind"><option>Atendimento</option><option>Observação</option><option>Mensagem enviada</option><option>Resposta recebida</option></select></label><label>Descrição<textarea name="note" maxLength={3000}/></label></>,x=>save("activity/"+modalRow?.id,x,"Atividade registrada."));break;
    case "task":modalContent=simpleForm(<><label>Próxima ação<input name="title" placeholder="Ex.: ligar para confirmar a proposta" required/></label><label>Data e hora ({timezone})<input name="due" type="datetime-local" required/></label></>,x=>save("task/"+modalRow?.id,x,"Retorno agendado."));break;
    case "assign":modalContent=simpleForm(<label>Responsável<select name="owner" defaultValue={modalRow?.owner||""}><option value="">Sem responsável</option>{ownerOptions}</select></label>,x=>save("assign/"+modalRow?.id,{owner:x.owner||null}));break;
    case "loss":modalContent=simpleForm(<label>Motivo da perda<textarea name="loss" required/></label>,x=>save("opportunity/"+modalRow?.id,{stage:modalRow?.target,loss:x.loss}));break;
    case "preferences":modalContent=simpleForm(<><label>Etiqueta<input name="tag" defaultValue={modalRow?.tag}/></label><label>Preferência de contato<select name="allowed" defaultValue={String(modalRow?.contact_allowed)}><option value="true">Contato permitido</option><option value="false">Não contatar</option></select></label></>,x=>save("lead/"+modalRow?.id,{tag:x.tag,allowed:x.allowed==="true"}));break;
    case "whatsapp": modalContent=<div className="stack"><label>Mensagem<textarea value={whatsapp} onChange={e=>setWhatsapp(e.target.value)}/></label><a className="primary" href={"https://wa.me/"+modalRow?.phone+"?text="+encodeURIComponent(whatsapp)} target="_blank" rel="noopener noreferrer" onClick={()=>save("activity/"+modalRow?.id,{kind:"Clique WhatsApp",note:"Link de conversa aberto."},"Clique registrado.")}>Abrir conversa <ExternalLink size={15}/></a></div>;break;
    case "review":modalContent=confirm("Descarte esta entrada após conferir os contatos correspondentes.",()=>save("review/"+modalRow?.id,{}),"Descartar entrada");break;
    case "delete":modalContent=confirm("Os dados pessoais serão excluídos. Quando houver vendas, o histórico financeiro será preservado com o contato anonimizado.",()=>run(async()=>{await api("lead/"+modalRow?.id+"/delete",{});setSelected("");shut();},"Dados pessoais excluídos."),"Confirmar exclusão");break;
    case "hook":modalContent=confirm("A nova chave será exibida uma vez. Uma chave anterior deixa de funcionar.",()=>run(async()=>{const x=await api("webhook",{});setModal({kind:"hook-key",row:x});}),"Gerar chave");break;
    case "hook-key":modalContent=<div className="stack"><p>Guarde esta chave no sistema que enviará os eventos.</p><input value={modalRow?.secret} readOnly/><button className="primary" onClick={()=>run(()=>navigator.clipboard.writeText(modalRow?.secret),"Chave copiada.",false)}>Copiar chave</button></div>;break;
    case "attachment":modalContent=<form className="stack" onSubmit={e=>{
      e.preventDefault();const file=new FormData(e.currentTarget).get("file");
      if(!(file instanceof File))return;
      run(async()=>{
        if(file.size>750000)throw Error("Use um arquivo de até 750 KB.");
        const bytes=new Uint8Array(await file.arrayBuffer());
        let binary="";
        for(const byte of bytes)binary+=String.fromCharCode(byte);
        await api("attachment/"+modalRow?.id,{name:file.name,mime:file.type,content:btoa(binary)});
        shut();
      },"Anexo adicionado.");
    }}><label>Arquivo de até 750 KB<input name="file" type="file" accept=".pdf,.png,.jpg,.jpeg,.txt" required/></label><button className="primary" disabled={busy}>Anexar arquivo</button></form>;break;
    case "attachment-delete":modalContent=confirm("Excluir o arquivo "+modalRow?.name+"?",()=>save("attachment/"+modalRow?.id+"/delete",{}),"Excluir arquivo");break;
    case "assistant-preview":modalContent=<div className="stack"><p>{modalRow?.kind==="tasks"?"Criar tarefa "+modalRow.title+" · "+modalRow.due.replace("T"," "):"Mover para "+modalRow?.rows[0]?.stage}</p>
      {modalRow?.rows.map((row:Row)=><div className="line" key={row.id}>{row.name}</div>)}
      <button className="primary" disabled={busy} onClick={()=>save("assistant-action/confirm",{id:modalRow?.id,confirmed:true},"Ação confirmada e registrada.")}>Confirmar ação</button></div>;break;
    case "group":modalContent=modalRow?.entries.map((r:Row)=><div className="line" key={r.id}><span className="grow">{r.name} · {dateLabel(r.closed)}</span><strong>{brl(Number(r.amount))}</strong></div>);break;
  }

  return <div className="shell">
    {menu&&<button className="menu-shade" aria-label="Fechar menu" onClick={()=>setMenu(false)}/>}
    <aside className={"sidebar "+(menu?"visible":"")}><Brand/><div className="company-select"><span className="company-icon">{(user.company||"MP").slice(0,2).toUpperCase()}</span><div><strong>{user.company||"Maximus Prime"}</strong><small>{user.org?"Ambiente comercial":"Administração"}</small></div></div>
      <nav aria-label="Menu principal"><small>ESPAÇO DE TRABALHO</small>{user.org?nav.map(([name,Icon])=><button key={name} aria-current={view===name?"page":undefined} className={view===name?"selected":""} onClick={()=>go(name)}><Icon size={18}/>{name}</button>):<button className="selected"><Users size={18}/> Empresas clientes</button>}</nav>
      <div className="sidebar-bottom"><div className="profile"><span className="avatar">{user.name.slice(0,2).toUpperCase()}</span><div><strong>{user.name}</strong><small>{user.role==="admin"?"Administrador":user.role==="gestor"?"Gestor comercial":user.role==="vendedor"?"Vendedor":"Admin Maximus"}</small></div><button className="icon-btn" aria-label="Sair" onClick={()=>run(async()=>{await api("logout",{});setUser(null);setRecords(initial);setStats(null);setForms([]);setMembers([]);setCompanies([]);setProspects(null);setProspectSelection([]);setAnswer(null);setInvite("");setSelected("");setLoginOptions([]);},"",false)}><LogOut size={17}/></button></div></div>
    </aside>
    <div className="body-shell"><header className="topbar"><button className="icon-btn mobile-menu" onClick={()=>setMenu(!menu)} aria-label="Abrir menu"><Menu size={22}/></button><span className="breadcrumb">Ambiente <b>/</b> <strong>{user.org?view:"Empresas clientes"}</strong></span>
      <div className="top-actions">{user.org&&<button className="icon-btn" aria-label="Ir para Meu dia" onClick={()=>go("Meu dia")}><Bell size={19}/></button>}<div className="avatar">{user.name.slice(0,2).toUpperCase()}</div></div></header>
      <main className="content"><div className="page-head"><div><h1>{user.org?titleMap[view]:"Empresas clientes"}</h1><p>{user.org?subtitle[view]:"Acompanhe o uso e gerencie o acesso das empresas."}</p></div><div className="inline">
        {user.org&&["Visão geral","Vendas","Assistente"].includes(view)&&period}
        {!user.org&&<button className="primary" onClick={()=>open("company")}><Plus size={17}/> Cadastrar empresa</button>}
        {user.org&&(view==="Leads"||view==="Funil")&&staff&&<button className="primary" onClick={()=>open("manual")}><Plus size={17}/> Novo lead</button>}
        {user.org&&view==="Visão geral"&&admin&&<button className="primary" onClick={()=>open("form")}><Plus size={17}/> Novo formulário</button>}
      </div></div>{!modal.kind&&notices}
      {!user.org?<section className="card panel"><h2>Ambientes cadastrados</h2>{companies.length?companies.map(c=><div className="line wrap" key={c.id}><div className="grow"><strong>{c.name}</strong><small>{c.members} membros · {c.leads} leads</small></div><span className="pill">{c.active?"Ativa":"Suspensa"}</span><button className="outline" onClick={()=>save("companies/"+c.id,{active:!c.active})}>{c.active?"Suspender":"Reativar"}</button></div>):<Empty text="Nenhuma empresa cadastrada"/>}</section>
      :!stats&&!error?<section className="card panel" aria-busy="true"><Empty text="Carregando seus dados…"/></section>:view==="Visão geral"?overview():view==="Meu dia"?daily():view==="Captação"?capture():view==="Leads"?leads():view==="Funil"?funnel():view==="Vendas"?sales():view==="Assistente"?assistant():settings()}
      </main>
    </div>
    {detail}
    {modal.kind&&<Modal title={headers[modal.kind]||"Maximus Leads"} onClose={shut}>{notices}{modalContent}</Modal>}
  </div>;
}
