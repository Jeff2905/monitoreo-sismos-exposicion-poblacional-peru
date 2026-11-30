// Compensaciones de la saga de reportes. Son IDEMPOTENTES (repetirlas no hace dano),
// por eso tambien sirven para recuperar sagas interrumpidas.
export const COMPENSACIONES = {
  guardar_reporte: (repo, ctx) => repo.eliminarReporte(ctx.reporteId),
  notificar_equipo: (repo, ctx) => repo.retractarNotificacion(ctx.notificacionId),
};
