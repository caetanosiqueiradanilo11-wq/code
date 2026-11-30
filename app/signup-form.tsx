"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Eye, EyeOff } from "lucide-react";
import { passwordLengthRule, passwordMaxLength, passwordMinLength } from "../lib/password-rules";

type Pending = { maskedEmail:string; resendAt:number; expiresAt:number; serverNow:number };
type SignupResponse = { pending?:Pending|null; error?:string; reference?:string; restart?:boolean };

export function generateAuthenticatorSecret() {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), n => alphabet[n & 31]).join("");
}

async function requestSignup(action="", data?:Record<string,string>, signal?:AbortSignal) {
  const response=await fetch("/api/signup"+action,{
    method:data?"POST":"GET",
    headers:data?{"Content-Type":"application/json"}:undefined,
    body:data?JSON.stringify(data):undefined,
    cache:"no-store",
    signal,
  });
  const result:SignupResponse=await response.json();
  return { result, ok:response.ok };
}

export default function SignupForm({ onVerified }: { onVerified: () => Promise<void> }) {
  const [name,setName]=useState("");
  const [email,setEmail]=useState("");
  const [password,setPassword]=useState("");
  const [confirmation,setConfirmation]=useState("");
  const [showPassword,setShowPassword]=useState(false);
  const [pending,setPending]=useState<Pending|null>(null);
  const [editing,setEditing]=useState(false);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [reference,setReference]=useState("");
  const [feedback,setFeedback]=useState("");
  const [busy,setBusy]=useState<""|"start"|"verify"|"resend">("");
  const [now,setNow]=useState(0);
  const [clockOffset,setClockOffset]=useState(0);
  const sending=useRef(false);
  const codeInput=useRef<HTMLInputElement>(null);
  const emailInput=useRef<HTMLInputElement>(null);
  const mismatch=confirmation.length>0 && password!==confirmation;
  const passwordType=showPassword?"text":"password";
  const remaining=pending?Math.max(0,Math.ceil((pending.resendAt-now-clockOffset)/1000)):0;
  const verifying=Boolean(pending && !editing);

  useEffect(()=>{
    const controller=new AbortController();
    requestSignup("",undefined,controller.signal).then(({result,ok})=>{
      if(controller.signal.aborted) return;
      if(!ok) {
        setError(result.error||"Não foi possível consultar seu cadastro. Tente novamente.");
        setReference(result.reference||"");
        return;
      }
      if(result.pending) {
        const clientNow=Date.now();
        setPending(result.pending);
        setNow(clientNow);
        setClockOffset(result.pending.serverNow-clientNow);
      }
    }).catch(()=>{
      if(!controller.signal.aborted) setError("Não foi possível consultar seu cadastro. Tente novamente.");
    }).finally(()=>{
      if(!controller.signal.aborted) setLoading(false);
    });
    return ()=>controller.abort();
  },[]);

  useEffect(()=>{
    if(!verifying || !pending) return;
    const timer=window.setInterval(()=>setNow(Date.now()),500);
    return ()=>window.clearInterval(timer);
  },[verifying,pending]);

  useEffect(()=>{
    if(verifying) codeInput.current?.focus();
    else if(editing) emailInput.current?.focus();
  },[verifying,editing]);

  async function run(action:"start"|"verify"|"resend", fields:Record<string,string>) {
    if(sending.current) return;
    sending.current=true;
    setError("");
    setReference("");
    setFeedback("");
    setBusy(action);
    try {
      const path=action==="start"?"":"/"+action;
      const {result,ok}=await requestSignup(path,fields);
      if(result.pending) {
        const clientNow=Date.now();
        setPending(result.pending);
        setNow(clientNow);
        setClockOffset(result.pending.serverNow-clientNow);
      }
      if(!ok) {
        if(result.restart) {
          setPending(null);
          setEditing(false);
        }
        setError(result.error||"Não foi possível concluir a solicitação. Tente novamente.");
        setReference(result.reference||"");
        return;
      }
      if(action==="verify") await onVerified();
      if(action==="start") {
        setEditing(false);
        setShowPassword(false);
        setPassword("");
        setConfirmation("");
      }
      if(action==="resend") {
        if(codeInput.current) codeInput.current.value="";
        codeInput.current?.focus();
        setFeedback("Enviamos um novo código para seu e-mail.");
      }
    } catch {
      setError("Não foi possível concluir a solicitação. Verifique a conexão e tente novamente.");
    } finally {
      sending.current=false;
      setBusy("");
    }
  }

  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(verifying) {
      const fields=new FormData(event.currentTarget);
      void run("verify",{code:String(fields.get("code"))});
      return;
    }
    if(password===confirmation) void run("start",{name,email,password,passwordConfirmation:confirmation});
  }

  const errorNotice=error&&<div className="notice error signup-error" role="alert">
    <p>{error}</p>{reference&&<small>Referência de suporte {reference}</small>}
  </div>;

  if(loading) return <p role="status">Verificando se há um cadastro pendente…</p>;

  if(verifying && pending) return (
    <form className="stack" onSubmit={submit}>
      <div>
        <h3>Confirme seu e-mail</h3>
        <p>Enviamos um código de verificação para seu e-mail <strong>{pending.maskedEmail}</strong>.</p>
        <small>O código é válido por 10 minutos e só pode ser usado uma vez.</small>
      </div>
      <label>Código de verificação
        <input name="code" ref={codeInput} inputMode="numeric" autoComplete="one-time-code"
          required pattern="[0-9]{6}" maxLength={6} title="Digite os 6 dígitos recebidos por e-mail." />
      </label>
      {errorNotice}
      {feedback&&<p className="notice success" role="status">{feedback}</p>}
      <button className="primary" disabled={Boolean(busy)}>{busy==="verify"?"Confirmando…":"Confirmar e-mail"}</button>
      <div className="verification-actions">
        <button type="button" className="outline" onClick={()=>void run("resend",{})} disabled={Boolean(busy)||remaining>0}>
          {busy==="resend"?"Enviando…":remaining>0?`Reenviar código (${remaining} s)`:"Reenviar código"}
        </button>
        <button type="button" className="plain" disabled={Boolean(busy)} onClick={()=>{
          setEditing(true);
          setError("");
          setReference("");
          setFeedback("");
        }}>Corrigir e-mail</button>
      </div>
    </form>
  );

  return (
    <form className="stack" onSubmit={submit}>
      {editing&&<p>Informe o endereço correto e preencha a senha para enviar um código ao novo e-mail.</p>}
      <label>Nome<input name="name" autoComplete="name" required minLength={2} maxLength={160} value={name} onChange={e=>setName(e.target.value)} /></label>
      <label>E-mail<input ref={emailInput} name="email" type="email" autoComplete="email" maxLength={254} required value={email} onChange={e=>setEmail(e.target.value)} /></label>
      <div className="password-field">
        <label htmlFor="signup-password">Senha</label>
        <div className="password-control">
          <input id="signup-password" name="password" type={passwordType} autoComplete="new-password"
            required minLength={passwordMinLength} maxLength={passwordMaxLength}
            aria-describedby="signup-password-rule" value={password} onChange={e=>setPassword(e.target.value)} />
          <button type="button" className="icon-btn" aria-label={showPassword ? "Ocultar senhas" : "Mostrar senhas"}
            onClick={()=>setShowPassword(value=>!value)}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button>
        </div>
        <small id="signup-password-rule">{passwordLengthRule}</small>
      </div>
      <div className="password-field">
        <label htmlFor="signup-confirmation">Confirmar senha</label>
        <input id="signup-confirmation" name="passwordConfirmation" type={passwordType} autoComplete="new-password" required
          maxLength={passwordMaxLength} value={confirmation} onChange={e=>setConfirmation(e.target.value)}
          aria-invalid={mismatch} aria-describedby={mismatch?"signup-password-mismatch":undefined} />
        {mismatch&&<small id="signup-password-mismatch" className="field-error" role="alert">As senhas não coincidem.</small>}
      </div>
      {errorNotice}
      <button className="primary" disabled={Boolean(busy)||mismatch}>{busy==="start"?"Enviando código…":"Criar minha conta"}</button>
      {editing&&<button className="plain" type="button" disabled={Boolean(busy)} onClick={()=>{setEditing(false);setError("");setReference("");}}>Voltar ao código</button>}
    </form>
  );
}
