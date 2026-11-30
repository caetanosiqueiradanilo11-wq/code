"use client";

import { useCallback, useRef, useState, type FormEvent } from "react";
import { Eye, EyeOff } from "lucide-react";
import { passwordLengthRule, passwordMaxLength, passwordMinLength } from "../lib/password-rules";

export type SignupDetails = {
  name: string;
  email: string;
  password: string;
  passwordConfirmation: string;
  secret: string;
  code: string;
};

export function generateAuthenticatorSecret() {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), n => alphabet[n & 31]).join("");
}

export default function SignupForm({ onSignup }: { onSignup: (data: SignupDetails) => Promise<void> }) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [secret, setSecret] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const mismatch = confirmation.length > 0 && password !== confirmation;
  const passwordType = showPassword ? "text" : "password";
  const focusCode = useCallback((input: HTMLInputElement | null) => { input?.focus(); }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current || password !== confirmation) return;
    if (!secret) {
      setSecret(generateAuthenticatorSecret());
      return;
    }
    const fields = new FormData(event.currentTarget);
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      await onSignup({
        name: String(fields.get("name")),
        email: String(fields.get("email")),
        password,
        passwordConfirmation: confirmation,
        secret,
        code: String(fields.get("code")),
      });
    } catch (cause) {
      setError(cause instanceof Error && !(cause instanceof TypeError)
        ? cause.message
        : "Não foi possível concluir o cadastro. Verifique a conexão e tente novamente.");
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return (
    <form className="stack" onSubmit={submit}>
      <label>Nome<input name="name" autoComplete="name" required minLength={2} maxLength={160} /></label>
      <label>E-mail<input name="email" type="email" autoComplete="email" maxLength={254} required /></label>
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
          aria-invalid={mismatch} aria-describedby={mismatch ? "signup-password-mismatch" : undefined} />
        {mismatch&&<small id="signup-password-mismatch" className="field-error" role="alert">As senhas não coincidem.</small>}
      </div>
      {secret&&<div className="stack">
        <div>
          <h3>Proteja seu acesso</h3>
          <p>Adicione esta chave ao seu aplicativo autenticador e digite o código de 6 dígitos.</p>
          <code className="secret" data-testid="signup-authenticator-secret">{secret}</code>
        </div>
        <label>Código do autenticador<input name="code" inputMode="numeric" autoComplete="one-time-code"
          required pattern="[0-9]{6}" maxLength={6} ref={focusCode} /></label>
      </div>}
      {error&&<p className="notice error" role="alert">{error}</p>}
      <button className="primary" disabled={busy||mismatch}>{busy ? "Criando conta…" : "Criar minha conta"}</button>
    </form>
  );
}
