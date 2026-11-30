export class SignupMailError extends Error {
  constructor(
    message: string,
    readonly reason: "configuration" | "provider" | "transport",
    readonly diagnostic: { missing?: string[]; providerStatus?: number } = {},
  ) {
    super(message);
  }
}

export async function sendSignupCode(email: string, code: string) {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.SIGNUP_EMAIL_FROM;
  if (!key?.trim() || !from?.trim()) {
    const missing = [];
    if (!key?.trim()) missing.push("RESEND_API_KEY");
    if (!from?.trim()) missing.push("SIGNUP_EMAIL_FROM");
    throw new SignupMailError("O envio do código por e-mail ainda não está disponível.", "configuration", { missing });
  }

  const endpoint = process.env.NODE_ENV === "development" && process.env.SIGNUP_MAIL_TEST_URL
    ? process.env.SIGNUP_MAIL_TEST_URL
    : "https://api.resend.com/emails";
  const text = `Maximus Prime | Maximus Leads\n\nSeu código de verificação é ${code}.\nEle é válido por 10 minutos e só pode ser usado uma vez.\n\nSe você não solicitou este cadastro, ignore este e-mail.`;
  const html = `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#f3f4f6;color:#1a1a1d;font-family:Arial,sans-serif">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="24"><tr><td align="center">
    <table role="presentation" width="100%" style="max-width:520px;background:#fff;border:1px solid #dedee2;border-radius:12px" cellspacing="0" cellpadding="24">
      <tr><td style="background:#19191d;color:#fff;font-size:20px;font-weight:bold">Maximus Prime <span style="color:#d6d6dd">| Maximus Leads</span></td></tr>
      <tr><td><h1 style="font-size:24px;margin:0 0 16px">Confirme seu e-mail</h1>
        <p>Digite este código na tela de cadastro do Maximus Leads.</p>
        <p style="background:#f3f4f6;border-radius:8px;padding:16px;text-align:center;font-size:34px;letter-spacing:5px;font-weight:bold">${code}</p>
        <p>O código é válido por <strong>10 minutos</strong> e só pode ser usado uma vez.</p>
        <p style="color:#555">Se você não solicitou este cadastro, ignore este e-mail.</p>
      </td></tr></table>
  </td></tr></table></body></html>`;

  try {
    const response = await fetch(endpoint, {
      method:"POST",
      headers:{ Authorization:`Bearer ${key}`, "Content-Type":"application/json" },
      body:JSON.stringify({ from, to:[email], subject:"Seu código de verificação da Maximus Prime", text, html }),
      signal:AbortSignal.timeout(8000),
      redirect:"error",
      cache:"no-store",
    });
    if (!response.ok) {
      throw new SignupMailError("Não foi possível enviar o código. Tente novamente em instantes.", "provider", { providerStatus: response.status });
    }
  } catch (cause) {
    if (cause instanceof SignupMailError) throw cause;
    throw new SignupMailError("Não foi possível enviar o código. Tente novamente em instantes.", "transport");
  }
}
