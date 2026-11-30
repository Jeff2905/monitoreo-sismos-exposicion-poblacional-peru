import { Router } from "express";
import { repoListo, dbConfigurada } from "../db/index.js";
import { generarReporte } from "../saga/reporte.saga.js";
import { autenticarSaga, permitirReporte } from "./auth.routes.js";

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
    return res.status(503).json({ ok: false, error: "Base de datos no disponible", detalle: e.message });
  }
}

router.get("/salud", async (req, res) => {
  if (!dbConfigurada()) return res.json({ ok: true, baseDeDatos: "no_configurada" });
  try {
    const repo = await repoListo();
    await repo.ping();
    return res.json({ ok: true, baseDeDatos: "conectada" });
  } catch (e) {
    return res.status(503).json({ ok: false, baseDeDatos: "error", detalle: e.message });
  }
});

router.post("/reportes", permitirReporte, (req, res) =>
  conRepo(res, async (repo) => {
    if (excedeLimite()) {
      return res.status(429).json({ ok: false, error: "Demasiadas ejecuciones; intenta de nuevo en un minuto" });
    }
    let reportesPruebaUsados = null;
    if (req.emailPruebaSaga) {
      if (!await repo.emailVerificado(req.emailPruebaSaga)) {
        return res.status(401).json({ ok: false, error: "La verificación del correo venció; verifica tu correo nuevamente." });
      }
      reportesPruebaUsados = await repo.reservarReportePrueba(req.emailPruebaSaga, 2);
      if (reportesPruebaUsados === null) {
        return res.status(402).json({ ok: false, registroRequerido: true, error: "Terminaste los 2 reportes de prueba. Registra una cuenta para continuar." });
      }
    }
    let reservaActiva = Boolean(req.emailPruebaSaga);
    try {
      const r = await generarReporte({ fallar: req.query.fallar, magnitudMinima: req.query.magnitudMinima }, { repo });
      if (!r.ok && req.emailPruebaSaga) {
        await repo.liberarReportePrueba(req.emailPruebaSaga);
        reservaActiva = false;
        reportesPruebaUsados -= 1;
      }
      return res.status(r.ok ? 201 : 500).json({ ...r, ...(req.emailPruebaSaga ? { prueba: { reportesRestantes: 2 - reportesPruebaUsados } } : {}) });
    } catch (e) {
      if (reservaActiva) await repo.liberarReportePrueba(req.emailPruebaSaga);
      throw e;
    }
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
