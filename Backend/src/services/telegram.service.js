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

export function enviarAvisoReporteTelegram(reporte) {
  const departamentos = reporte.departamentosAfectados?.length
    ? reporte.departamentosAfectados.join(", ")
    : "Sin departamentos identificados";
  const mensaje = [
    "📢 Nuevo reporte sísmico publicado",
    `ID: ${reporte.id}`,
    `Magnitud mínima: ${reporte.magnitudMinima}`,
    `Sismos fuertes: ${reporte.sismosFuertes}`,
    `Población expuesta: ${Number(reporte.poblacionExpuesta || 0).toLocaleString("es-PE")}`,
    `Departamentos: ${departamentos}`,
    `Fecha: ${new Date(reporte.creado).toLocaleString("es-PE")}`,
  ].join("\n");
  return enviarMensajeTelegram(mensaje);
}

export function enviarCorreccionTelegram(contexto) {
  return enviarMensajeTelegram([
    "⚠️ Corrección de reporte sísmico",
    `La ejecución ${contexto.ejecucionId} fue compensada y el reporte ${contexto.reporteId} no debe considerarse vigente.`,
  ].join("\n"));
}
