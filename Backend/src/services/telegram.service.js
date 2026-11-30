const token = () => process.env.TELEGRAM_BOT_TOKEN?.trim();
const chatId = () => process.env.TELEGRAM_CHAT_ID?.trim();

export function estadoConfiguracionTelegram() {
  const tieneToken = Boolean(token());
  const tieneChat = Boolean(chatId());
  if (tieneToken && tieneChat) return "configurado";
  if (tieneToken || tieneChat) return "incompleto";
  return "sin_configurar";
}

async function enviarMensajeTelegram(texto) {
  const botToken = token();
  const destino = chatId();
  if (!botToken || !destino) throw new Error("Configura TELEGRAM_BOT_TOKEN y TELEGRAM_CHAT_ID en Render");

  const response = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: destino, text: texto, disable_web_page_preview: true }),
    signal: AbortSignal.timeout(10_000),
  });
  const resultado = await response.json().catch(() => ({}));
  if (!response.ok || !resultado.ok) {
    throw new Error(resultado.description || `Telegram respondió HTTP ${response.status}`);
  }
  return { messageId: resultado.result?.message_id };
}

export function enviarAlertaSismoTelegram(sismo) {
  const fecha = typeof sismo.fecha === "number"
    ? new Date(sismo.fecha).toLocaleString("es-PE", { timeZone: "America/Lima" })
    : `${sismo.fecha || "Fecha no disponible"}${sismo.hora ? ` ${sismo.hora}` : ""}`;
  const mensaje = [
    "🚨 Nuevo sismo reportado por el IGP",
    `Magnitud: ${sismo.magnitud ?? "N/D"}`,
    `Departamento: ${sismo.departamento || "No identificado"}`,
    `Referencia: ${sismo.referencia || "No disponible"}`,
    `Profundidad: ${sismo.profundidad ?? "N/D"} km`,
    `Fecha: ${fecha}`,
  ].join("\n");
  return enviarMensajeTelegram(mensaje);
}
