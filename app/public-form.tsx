"use client";
import { useState } from "react";
import { ArrowUpRight, CheckCircle2, Layers3 } from "lucide-react";
export default function PublicForm({form,test}:{form:{slug:string;title:string;description:string;service:string;fields:Record<string,string>};test:boolean}){
  const [state,set]=useState({busy:false,message:"",error:""});
  return <main className="public-shell"><div className="public-card">
    <div className="brand"><span className="mark"><Layers3 size={19}/></span><span>Maximus <b>Leads</b></span></div>
    <h1>{form.title}</h1><p>{form.description}</p>{form.service&&<span className="pill">{form.service}</span>}
    {test&&<p className="notice">Envio de teste · excluído dos indicadores comerciais.</p>}
    {state.message?<div className="notice success"><CheckCircle2 size={18}/>{state.message}</div>:<form className="stack" onSubmit={async e=>{
      e.preventDefault(); const data=Object.fromEntries(new FormData(e.currentTarget));
      set({busy:true,message:"",error:""});
      const utm=Object.fromEntries([...new URLSearchParams(location.search)].filter(([k])=>/^utm_(source|medium|campaign|content|term)$/.test(k)).map(([k,v])=>[k,v.slice(0,200)]));
      try {
        const res=await fetch("/api/public/"+form.slug+(test?"/teste":""),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...data,utm})});
        const out=await res.json(); if(!res.ok) throw Error(out.error);
        set({busy:false,message:out.message,error:""});
      }catch(error){set({busy:false,message:"",error:(error as Error).message});}
    }}>
      <label>Nome<input name="name" required minLength={2} maxLength={160} autoComplete="name"/></label>
      {Object.entries({email:"E-mail",phone:"Telefone",interest:"Interesse"}).filter(([key])=>form.fields[key]!=="hidden").map(([key,label])=><label key={key}>{label}<input name={key} required={form.fields[key]==="required"} type={key==="email"?"email":key==="phone"?"tel":"text"}/></label>)}
      <input name="website" className="trap" tabIndex={-1} aria-hidden="true" autoComplete="off"/>
      {state.error&&<p className="notice error" role="alert">{state.error}</p>}
      <button className="primary" disabled={state.busy}>{state.busy?"Enviando…":"Enviar solicitação"}<ArrowUpRight size={16}/></button>
    </form>}
  </div></main>;
}
