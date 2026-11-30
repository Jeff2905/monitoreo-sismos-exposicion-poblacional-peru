import { Router } from "express";
import { repoListo, dbConfigurada } from "../db/index.js";
import { generarReporte } from "../saga/reporte.saga.js";
import { autenticarSaga, authConfigurada } from "./auth.routes.js";
import { estadoConfiguracionTelegram } from "../services/telegram.service.js";
import { datosError, logEvento } from "../logger.js";

const router = Router();

// Limite simple: maximo 20 ejecuciones de saga por minuto (global), porque POST escribe en la base de datos.
const ventana = [];
function excedeLimite(max = 20, ms = 60_000) {
  const ahora = Date.now();
  while (ventana.length && ahora - ventana[0] > ms) ventana.shift();
  if (ventana.length >= max) return true;
  ventana.push(ahora);
  return false;
}

async function conRepo(res, fn) {
  try {
    const repo = await repoListo();
    if (!repo) {
      return res.status(503).json({ ok: false, error: "Base de datos no configurada: define DATABASE_URL en las variables de entorno" });
    }
    return await fn(repo);
  } catch (e) {
    logEvento("error", "base_datos_no_disponible", { error: datosError(e) });
    return res.status(503).json({ ok: false, error: "Base de datos no disponible" });
  }
}

router.get("/salud", async (req, res) => {
  const dependencias = {
    baseDeDatos: dbConfigurada() ? "no_verificada" : "no_configurada",
    autenticacion: authConfigurada() ? "configurada" : "no_configurada",
    telegram: estadoConfiguracionTelegram(),
    monitorAutomatico: process.env.SISMO_MONITOR_SECRET?.trim().length >= 32 ? "configurado" : "no_configurado",
  };
  if (!dbConfigurada()) return res.json({ ok: true, estado: "degradado", baseDeDatos: "no_configurada", dependencias });
  try {
    const repo = await repoListo();
    await repo.ping();
    dependencias.baseDeDatos = "conectada";
    const telegram = estadoConfiguracionTelegram();
    const monitorIncompleto = telegram === "configurado" && dependencias.monitorAutomatico !== "configurado";
    const degradado = !authConfigurada() || telegram === "incompleto" || monitorIncompleto;
    return res.json({ ok: true, estado: degradado ? "degradado" : "operativo", baseDeDatos: "conectada", dependencias });
  } catch (e) {
    logEvento("error", "healthcheck_base_datos_fallido", { error: datosError(e) });
    dependencias.baseDeDatos = "error";
    return res.status(503).json({ ok: false, estado: "degradado", baseDeDatos: "error", dependencias });
  }
});

router.post("/reportes", autenticarSaga, (req, res) =>
  conRepo(res, async () => {
    if (excedeLimite()) {
      return res.status(429).json({ ok: false, error: "Demasiadas ejecuciones; intenta de nuevo en un minuto" });
    }
    const r = await generarReporte({ fallar: req.query.fallar, magnitudMinima: req.query.magnitudMinima });
    return res.status(r.ok ? 201 : 500).json(r);
  })
);

router.get("/reportes", autenticarSaga, (req, res) => conRepo(res, async (repo) => res.json(await repo.listarReportes())));
router.get("/sagas", autenticarSaga, (req, res) => conRepo(res, async (repo) => res.json(await repo.listarEjecuciones())));
router.get("/sagas/:id", autenticarSaga, (req, res) =>
  conRepo(res, async (repo) => {
    const id = String(req.params.id).slice(0, 80);
    const ejecucion = await repo.obtenerEjecucion(id);
    if (!ejecucion) return res.status(404).json({ ok: false, error: "Ejecucion no encontrada" });
    return res.json({ ...ejecucion, eventos: await repo.eventosDe(id) });
  })
);

export default router;
