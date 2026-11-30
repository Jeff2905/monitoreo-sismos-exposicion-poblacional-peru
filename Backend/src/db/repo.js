import { ESQUEMA } from "./esquema.js";

const aReporte = (r) => ({
  id: r.id,
  estado: r.estado,
  creado: r.creado,
  totalSismos: r.total_sismos,
  zonas: JSON.parse(r.zonas),
  magnitudMinima: r.magnitud_minima,
  sismosFuertes: r.sismos_fuertes,
  poblacionExpuesta: r.poblacion_expuesta,
  departamentosAfectados: JSON.parse(r.departamentos_afectados),
  datosGenerados: r.datos_generados,
  datosDesactualizados: Boolean(r.datos_desactualizados),
  ejecucionId: r.ejecucion_id,
});

const aEjecucion = (r) => ({
  id: r.id,
  saga: r.saga,
  estado: r.estado,
  inicio: r.inicio,
  fin: r.fin,
  pasoFallido: r.paso_fallido,
  error: r.error,
  contexto: r.contexto ? JSON.parse(r.contexto) : {},
});

// Repositorio: recibe cualquier objeto con query(sql, params) -> { rows } (pg.Pool o un adaptador de prueba).
export function crearRepo(db) {
  return {
    async inicializar() {
      for (const sql of ESQUEMA) await db.query(sql);
    },
    async ping() {
      await db.query("SELECT 1");
      return true;
    },

    // ---------- reportes ----------
    async contarReportes() {
      const r = await db.query("SELECT id FROM reportes");
      return r.rows.length;
    },
    async guardarReporte(r) {
      await db.query(
        `INSERT INTO reportes (id, estado, creado, total_sismos, zonas, magnitud_minima, sismos_fuertes,
           poblacion_expuesta, departamentos_afectados, datos_generados, datos_desactualizados, ejecucion_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [r.id, r.estado, r.creado, r.totalSismos, JSON.stringify(r.zonas), r.magnitudMinima, r.sismosFuertes,
         r.poblacionExpuesta, JSON.stringify(r.departamentosAfectados), r.datosGenerados ?? null,
         r.datosDesactualizados ? 1 : 0, r.ejecucionId ?? null]
      );
    },
    async publicarReporte(id) {
      await db.query("UPDATE reportes SET estado = 'publicado' WHERE id = $1", [id]);
    },
    async eliminarReporte(id) {
      await db.query("DELETE FROM reportes WHERE id = $1", [id]);
    },
    async obtenerReporte(id) {
      const r = await db.query("SELECT * FROM reportes WHERE id = $1", [id]);
      return r.rows[0] ? aReporte(r.rows[0]) : null;
    },
    async listarReportes(limite = 50) {
      const r = await db.query("SELECT * FROM reportes ORDER BY creado DESC LIMIT $1", [limite]);
      return r.rows.map(aReporte);
    },

    // ---------- notificaciones ----------
    async crearNotificacion(n) {
      await db.query(
        "INSERT INTO notificaciones (id, reporte_id, estado, creado) VALUES ($1,$2,'enviada',$3)",
        [n.id, n.reporteId, n.creado]
      );
    },
    async retractarNotificacion(id) {
      await db.query("UPDATE notificaciones SET estado = 'retractada' WHERE id = $1", [id]);
    },
    async obtenerNotificacion(id) {
      const r = await db.query("SELECT * FROM notificaciones WHERE id = $1", [id]);
      return r.rows[0] ? { id: r.rows[0].id, reporteId: r.rows[0].reporte_id, estado: r.rows[0].estado, creado: r.rows[0].creado } : null;
    },

    // ---------- sagas (bitacora persistente) ----------
    async iniciarEjecucion(e) {
      await db.query(
        "INSERT INTO saga_ejecuciones (id, saga, estado, inicio, contexto) VALUES ($1,$2,'en_curso',$3,$4)",
        [e.id, e.saga, e.inicio, e.contexto]
      );
    },
    async finalizarEjecucion(id, { estado, pasoFallido = null, error = null, fin }) {
      await db.query(
        "UPDATE saga_ejecuciones SET estado = $1, fin = $2, paso_fallido = $3, error = $4 WHERE id = $5",
        [estado, fin, pasoFallido, error, id]
      );
    },
    async registrarEvento(ejecucionId, orden, e) {
      await db.query(
        "INSERT INTO saga_eventos (id, ejecucion_id, orden, evento, paso, detalle, hora) VALUES ($1,$2,$3,$4,$5,$6,$7)",
        [`${ejecucionId}-${orden}`, ejecucionId, orden, e.evento, e.paso, e.detalle ?? null, e.hora]
      );
    },
    async listarEjecuciones(limite = 30) {
      const r = await db.query("SELECT * FROM saga_ejecuciones ORDER BY inicio DESC LIMIT $1", [limite]);
      return r.rows.map(aEjecucion);
    },
    async obtenerEjecucion(id) {
      const r = await db.query("SELECT * FROM saga_ejecuciones WHERE id = $1", [id]);
      return r.rows[0] ? aEjecucion(r.rows[0]) : null;
    },
    async eventosDe(ejecucionId) {
      const r = await db.query(
        "SELECT orden, evento, paso, detalle, hora FROM saga_eventos WHERE ejecucion_id = $1 ORDER BY orden",
        [ejecucionId]
      );
      return r.rows.map((x) => ({ orden: x.orden, evento: x.evento, paso: x.paso, detalle: x.detalle, hora: x.hora }));
    },
    async ejecucionesEnCurso() {
      const r = await db.query("SELECT * FROM saga_ejecuciones WHERE estado = 'en_curso'");
      return r.rows.map(aEjecucion);
    },

    // ---------- cuentas y cuota de prueba ----------
    async crearUsuario(u) {
      await db.query(
        "INSERT INTO usuarios (id, email, nombre, password_hash, creado) VALUES ($1,$2,$3,$4,$5)",
        [u.id, u.email, u.nombre, u.passwordHash, u.creado]
      );
    },
    async usuarioPorEmail(email) {
      const r = await db.query("SELECT id, email, nombre, password_hash, creado FROM usuarios WHERE email = $1", [email]);
      return r.rows[0] ? { id: r.rows[0].id, email: r.rows[0].email, nombre: r.rows[0].nombre,
        passwordHash: r.rows[0].password_hash, creado: r.rows[0].creado } : null;
    },
    async pruebaPorId(id) {
      const r = await db.query("SELECT reportes FROM saga_pruebas WHERE id = $1", [id]);
      return r.rows[0]?.reportes ?? 0;
    },
    async reservarReportePrueba(id, maximo = 2) {
      const r = await db.query(
        `INSERT INTO saga_pruebas (id, reportes, actualizado) VALUES ($1,1,$2)
         ON CONFLICT (id) DO UPDATE SET reportes = saga_pruebas.reportes + 1, actualizado = EXCLUDED.actualizado
         WHERE saga_pruebas.reportes < $3 RETURNING reportes`,
        [id, new Date().toISOString(), maximo]
      );
      return r.rows[0]?.reportes ?? null;
    },
    async liberarReportePrueba(id) {
      await db.query("UPDATE saga_pruebas SET reportes = CASE WHEN reportes > 0 THEN reportes - 1 ELSE 0 END, actualizado = $1 WHERE id = $2", [new Date().toISOString(), id]);
    },
    async guardarCodigoVerificacion(c) {
      await db.query(
        `INSERT INTO codigos_email (email, codigo_hash, vence, intentos, enviado, verificado_hasta)
         VALUES ($1,$2,$3,0,$4,NULL)
         ON CONFLICT (email) DO UPDATE SET codigo_hash = EXCLUDED.codigo_hash, vence = EXCLUDED.vence,
           intentos = 0, enviado = EXCLUDED.enviado`,
        [c.email, c.codigoHash, c.vence, c.enviado]
      );
    },
    async codigoVerificacion(email) {
      const r = await db.query("SELECT email, codigo_hash, vence, intentos, verificado_hasta FROM codigos_email WHERE email = $1", [email]);
      return r.rows[0] ? { email: r.rows[0].email, codigoHash: r.rows[0].codigo_hash, vence: r.rows[0].vence,
        intentos: r.rows[0].intentos, verificadoHasta: r.rows[0].verificado_hasta } : null;
    },
    async aumentarIntentoCodigo(email) {
      await db.query("UPDATE codigos_email SET intentos = intentos + 1 WHERE email = $1", [email]);
    },
    async marcarEmailVerificado(email, hasta) {
      await db.query("UPDATE codigos_email SET codigo_hash = NULL, verificado_hasta = $1 WHERE email = $2", [hasta, email]);
    },
    async eliminarCodigoVerificacion(email) {
      await db.query("DELETE FROM codigos_email WHERE email = $1", [email]);
    },
    async emailVerificado(email, ahora = new Date().toISOString()) {
      const r = await db.query("SELECT verificado_hasta FROM codigos_email WHERE email = $1", [email]);
      return Boolean(r.rows[0]?.verificado_hasta && r.rows[0].verificado_hasta > ahora);
    },
  };
}
