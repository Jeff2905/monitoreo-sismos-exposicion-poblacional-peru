import { randomUUID } from "node:crypto";
import { repoListo } from "../db/index.js";
import { ejecutarSaga } from "./saga.js";
import { getExposicion } from "../services/exposicion.service.js";
import { enviarAvisoReporteTelegram, enviarCorreccionTelegram, estadoConfiguracionTelegram } from "../services/telegram.service.js";

export function normalizarUmbral(valor) {
  if (valor === undefined || valor === null || String(valor).trim() === "") return 4.5;
  const n = Number(valor);
  return Number.isFinite(n) && n >= 0 ? Math.min(n, 9) : 4.5;
}

export function analizarSismosFuertes(exposicion, magnitudMinima) {
  const sismosFuertes = (exposicion.sismos ?? []).filter((s) => Number(s.magnitud) >= magnitudMinima);
  const normalizar = (s) => (s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toUpperCase();
  const zonas = new Map((exposicion.zonas ?? []).map((z) => [normalizar(z.departamento), z]));
  const departamentosAfectados = [...new Set(sismosFuertes.map((s) => zonas.get(normalizar(s.departamento))?.departamento ?? s.departamento ?? "OCEANO"))].sort();
  const poblacionExpuesta = departamentosAfectados.reduce((total, d) => total + (Number(zonas.get(normalizar(d))?.poblacion) || 0), 0);
  return { sismosFuertes: sismosFuertes.length, departamentosAfectados, poblacionExpuesta };
}

export async function generarReporte({ fallar, magnitudMinima: umbral } = {}, deps = {}) {
  const repo = deps.repo ?? await repoListo();
  if (!repo) throw new Error("Base de datos no configurada: define DATABASE_URL");
  const obtenerExposicion = deps.obtenerExposicion ?? getExposicion;
  const magnitudMinima = normalizarUmbral(umbral);
  const ejecucionId = randomUUID();
  const ctx = { ejecucionId, reporteId: randomUUID(), notificacionId: randomUUID(), magnitudMinima };
  const inicio = new Date().toISOString();
  const bitacora = [];
  let orden = 0;
  await repo.iniciarEjecucion({ id: ejecucionId, saga: "generar_reporte_exposicion", inicio, contexto: JSON.stringify(ctx) });

  const persistir = async (evento, paso, detalle) => {
    const e = { evento, paso, detalle, hora: new Date().toISOString() };
    bitacora.push(e);
    await repo.registrarEvento(ejecucionId, orden++, e);
  };
  const simularFalla = (clave) => { if (fallar === clave) throw new Error(`falla simulada en el paso "${clave}"`); };
  const pasos = [
    { nombre: "obtener_exposicion", accion: async (c) => { c.exposicion = await obtenerExposicion(); } },
    { nombre: "analizar_sismos_fuertes", accion: async (c) => { c.analisis = analizarSismosFuertes(c.exposicion, c.magnitudMinima); } },
    { nombre: "guardar_reporte", accion: async (c) => {
      simularFalla("guardar");
      const maxReportes = Math.max(1, Number(process.env.MAX_REPORTES) || 200);
      if (await repo.contarReportes() >= maxReportes) throw new Error("almacen de reportes lleno");
      c.reporte = { id: c.reporteId, estado: "borrador", creado: new Date().toISOString(), totalSismos: c.exposicion.sismos.length,
        zonas: c.exposicion.zonas, magnitudMinima: c.magnitudMinima, ...c.analisis, datosGenerados: c.exposicion.generado,
        datosDesactualizados: c.exposicion.desactualizado, ejecucionId };
      await repo.guardarReporte(c.reporte);
    }, compensar: async (c) => repo.eliminarReporte(c.reporteId) },
    {
      nombre: "notificar_equipo",
      accion: async (c) => {
        simularFalla("notificar");
        const configuracion = estadoConfiguracionTelegram();
        if (configuracion === "incompleto") throw new Error("Configura TELEGRAM_BOT_TOKEN y TELEGRAM_CHAT_ID juntos en Render");
        let estado = "pendiente_configuracion";
        if (configuracion === "configurado") {
          let avisoEnviado = false;
          try {
            await enviarAvisoReporteTelegram(c.reporte);
            avisoEnviado = true;
            estado = "enviada";
            await repo.crearNotificacion({ id: c.notificacionId, reporteId: c.reporteId, estado, creado: new Date().toISOString() });
          } catch (e) {
            if (avisoEnviado) await enviarCorreccionTelegram(c);
            throw e;
          }
        } else {
          await repo.crearNotificacion({ id: c.notificacionId, reporteId: c.reporteId, estado, creado: new Date().toISOString() });
        }
        c.estadoNotificacion = estado;
      },
      detalleOk: (c) => c.estadoNotificacion === "enviada"
        ? "Aviso enviado al chat de Telegram"
        : "Telegram pendiente de configuración; el registro quedó guardado en PostgreSQL",
      compensar: async (c) => {
        if (estadoConfiguracionTelegram() === "configurado") await enviarCorreccionTelegram(c);
        await repo.retractarNotificacion(c.notificacionId);
      },
    },
    { nombre: "publicar_reporte", accion: async (c) => { simularFalla("publicar"); await repo.publicarReporte(c.reporteId); } },
  ];

  // Mantiene eventos "inicio" persistidos para poder compensar tras un reinicio.
  const instrumentados = pasos.map((p) => ({ ...p, accion: async (c) => { await persistir("inicio", p.nombre); await p.accion(c); } }));
  const r = await ejecutarSaga("generar_reporte_exposicion", instrumentados, ctx);
  for (const e of r.bitacora) await persistir(e.evento, e.paso, e.detalle);
  const resultado = r.ok ? "completada" : (r.bitacora.some((e) => e.evento === "compensacion_fallida") ? "compensacion_incompleta" : "compensada");
  await repo.finalizarEjecucion(ejecucionId, { estado: resultado, pasoFallido: r.pasoFallido, error: r.error, fin: new Date().toISOString() });
  if (!r.ok) return { ...r, ejecucionId };
  return { ...r, ejecucionId, reporte: await repo.obtenerReporte(ctx.reporteId) };
}
