import { enviarCorreccionTelegram, estadoConfiguracionTelegram } from "../services/telegram.service.js";

async function compensarNotificacion(repo, contexto) {
  if (estadoConfiguracionTelegram() === "configurado") await enviarCorreccionTelegram(contexto);
  await repo.retractarNotificacion(contexto.notificacionId);
}

// Compensaciones de la saga de reportes. Son IDEMPOTENTES (repetirlas no hace dano),
// por eso tambien sirven para recuperar sagas interrumpidas.
export const COMPENSACIONES = {
  guardar_reporte: (repo, ctx) => repo.eliminarReporte(ctx.reporteId),
  notificar_equipo: compensarNotificacion,
};
