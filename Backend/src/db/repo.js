import { ESQUEMA } from "./esquema.js";

// Los nombres físicos de estas columnas se conservan por compatibilidad con la BD existente;
// la API expone nombres que describen la suma departamental sin sugerir proximidad al epicentro.
const aReporte = (r) => ({
  id: r.id,
  estado: r.estado,
  creado: r.creado,
  totalSismos: r.total_sismos,
  zonas: JSON.parse(r.zonas),
  magnitudMinima: r.magnitud_minima,
  sismosFuertes: r.sismos_fuertes,
  poblacionTotalDepartamentosConSismosFuertes: r.poblacion_expuesta,
  departamentosConSismosFuertes: JSON.parse(r.departamentos_afectados),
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
         r.poblacionTotalDepartamentosConSismosFuertes, JSON.stringify(r.departamentosConSismosFuertes), r.datosGenerados ?? null,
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
        "INSERT INTO notificaciones (id, reporte_id, estado, creado) VALUES ($1,$2,$3,$4)",
        [n.id, n.reporteId, n.estado || "enviada", n.creado]
      );
    },
    async retractarNotificacion(id) {
      await db.query("UPDATE notificaciones SET estado = 'retractada' WHERE id = $1", [id]);
    },
    async obtenerNotificacion(id) {
      const r = await db.query("SELECT * FROM notificaciones WHERE id = $1", [id]);
      return r.rows[0] ? { id: r.rows[0].id, reporteId: r.rows[0].reporte_id, estado: r.rows[0].estado, creado: r.rows[0].creado } : null;
    },

    // ---------- monitoreo de sismos y deduplicación de avisos ----------
    async lineaBaseSismosLista() {
      const r = await db.query("SELECT valor FROM monitor_estado WHERE clave = $1", ["sismos_linea_base"]);
      return Boolean(r.rows[0]);
    },
    async guardarLineaBaseSismos(sismos, claveDe) {
      for (const s of sismos) {
        await db.query(
          `INSERT INTO sismos_alertas (clave, fecha, hora, magnitud, profundidad, departamento, referencia, lat, lon, estado, detectado)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'base',$10) ON CONFLICT (clave) DO NOTHING`,
          [claveDe(s), String(s.fecha), s.hora ?? null, Number(s.magnitud) || null, Number(s.profundidad) || null,
            s.departamento ?? null, s.referencia ?? null, s.lat ?? null, s.lon ?? null, new Date().toISOString()]
        );
      }
      await db.query(
        "INSERT INTO monitor_estado (clave, valor) VALUES ($1,$2) ON CONFLICT (clave) DO NOTHING",
        ["sismos_linea_base", new Date().toISOString()]
      );
    },
    async registrarSismoPendiente(s, clave) {
      const r = await db.query(
        `INSERT INTO sismos_alertas (clave, fecha, hora, magnitud, profundidad, departamento, referencia, lat, lon, estado, detectado)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'pendiente',$10) ON CONFLICT (clave) DO NOTHING RETURNING clave`,
        [clave, String(s.fecha), s.hora ?? null, Number(s.magnitud) || null, Number(s.profundidad) || null,
          s.departamento ?? null, s.referencia ?? null, s.lat ?? null, s.lon ?? null, new Date().toISOString()]
      );
      return r.rows.length > 0;
    },
    async sismosPendientes() {
      const r = await db.query("SELECT * FROM sismos_alertas WHERE estado = 'pendiente' ORDER BY fecha, hora");
      return r.rows;
    },
    async marcarSismoNotificado(clave) {
      await db.query("UPDATE sismos_alertas SET estado = 'notificado', notificado = $1 WHERE clave = $2", [new Date().toISOString(), clave]);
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
  };
}
