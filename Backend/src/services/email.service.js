export async function enviarCodigoVerificacion(email, codigo) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey || !from) throw new Error("Servicio de correo no configurado");

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [email],
      subject: "Código de verificación · Monitoreo de Sismos",
      text: `Tu código de verificación es ${codigo}. Vence en 10 minutos. Si no solicitaste este código, ignora este mensaje.`,
      html: `<p>Tu código de verificación es:</p><p style="font-size:28px;font-weight:bold;letter-spacing:6px">${codigo}</p><p>Vence en 10 minutos. Si no solicitaste este código, ignora este mensaje.</p>`,
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`Proveedor de correo respondió ${response.status}`);
}
