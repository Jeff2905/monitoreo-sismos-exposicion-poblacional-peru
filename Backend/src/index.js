import express from "express";
import cors from "cors";
import "dotenv/config";
import { validarConfiguracion } from "./config.js";
import { logEvento, datosError } from "./logger.js";

import { fetchSismos } from "./services/igp.service.js";
import { fetchPoblacion } from "./services/inei.service.js";
import { getExposicion } from "./services/exposicion.service.js";
import rutasSaga from "./rutas/saga.routes.js";
import rutasAuth from "./rutas/auth.routes.js";
import rutasAlertas from "./rutas/alertas.routes.js";
import { cerrarBD, inicializarBD } from "./db/index.js";
import { recuperarSagasInterrumpidas } from "./saga/recuperacion.js";

const configuracion = validarConfiguracion();
if (configuracion.errores.length) {
  logEvento("error", "configuracion_invalida", { errores: configuracion.errores });
  process.exit(1);
}
for (const aviso of configuracion.avisos) logEvento("warn", "configuracion_opcional", { aviso });

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);

app.use(cors({
  origin: configuracion.origenes,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
}));

app.use(express.json({ limit: "32kb" }));
app.get("/", (req, res) => {
  res.json({
    mensaje: "Backend funcionando correctamente",
    endpoints: ["/api/sismos", "/api/poblacion", "/api/sismos-poblacion"],
  });
});

const wrap = (fn) => async (req, res) => {
  try {
    res.json(await fn(req));
  } catch (error) {
    logEvento("error", "fuente_externa_no_disponible", {
      path: req.path,
      error: datosError(error),
    });
    res.status(503).json({ error: "Servicio externo temporalmente no disponible" });
  }
};

app.get("/api/sismos", wrap((req) => fetchSismos(Math.min(Number(req.query.limit) || 100, 500))));
app.get("/api/poblacion", wrap(() => fetchPoblacion()));
app.get("/api/sismos-poblacion", wrap(() => getExposicion()));
// Ruta anterior conservada para clientes existentes; no calcula exposición al epicentro.
app.get("/api/exposicion", wrap(() => getExposicion()));
app.use("/api/auth", rutasAuth);
app.use("/api/alertas", rutasAlertas);
app.use("/api", rutasSaga);

app.use((req, res) => res.status(404).json({ error: "Ruta no encontrada" }));
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  const status = Number.isInteger(error.status) && error.status >= 400 && error.status <= 599 ? error.status : 500;
  if (status >= 500) logEvento("error", "solicitud_no_controlada", { path: req.path, error: datosError(error) });
  const mensaje = status === 413 ? "La solicitud excede el tamaño permitido" : status < 500 ? "Solicitud inválida" : "Error interno del servidor";
  return res.status(status).json({ error: mensaje });
});

const puerto = Number(process.env.PORT || 4000);
const servidor = app.listen(puerto, () => {
  logEvento("info", "servidor_iniciado", { port: puerto, environment: process.env.NODE_ENV || "development" });
  inicializarBD()
    .then(async (repo) => {
      if (!repo) return;
      const recuperadas = await recuperarSagasInterrumpidas(repo);
      if (recuperadas.length) logEvento("warn", "sagas_recuperadas", { count: recuperadas.length });
    })
    .catch((error) => logEvento("error", "inicializacion_base_datos_fallida", { error: datosError(error) }));
});

servidor.on("error", (error) => {
  logEvento("error", "servidor_http_fallido", { error: datosError(error) });
  process.exitCode = 1;
});

let cerrando = false;
function apagar(señal) {
  if (cerrando) return;
  cerrando = true;
  logEvento("info", "apagado_iniciado", { signal: señal });

  const temporizador = setTimeout(() => {
    logEvento("warn", "apagado_forzado", { timeoutMs: Number(process.env.SHUTDOWN_TIMEOUT_MS || 20000) });
    servidor.closeAllConnections?.();
  }, Number(process.env.SHUTDOWN_TIMEOUT_MS || 20000));
  temporizador.unref();

  servidor.close(async (error) => {
    if (error) logEvento("error", "servidor_http_cierre_fallido", { error: datosError(error) });
    try {
      await cerrarBD();
      logEvento("info", "apagado_completado");
    } catch (errorBD) {
      process.exitCode = 1;
      logEvento("error", "base_datos_cierre_fallido", { error: datosError(errorBD) });
    } finally {
      clearTimeout(temporizador);
    }
  });
}

process.once("SIGTERM", () => apagar("SIGTERM"));
process.once("SIGINT", () => apagar("SIGINT"));
