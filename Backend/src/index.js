import express from "express";
import cors from "cors";
import dotenv from "dotenv";
dotenv.config();
import { fetchSismos } from "./services/igp.service.js";
import { fetchPoblacion } from "./services/inei.service.js";
import { getExposicion } from "./services/exposicion.service.js";
import rutasSaga from "./rutas/saga.routes.js";
import rutasAuth from "./rutas/auth.routes.js";
import rutasAlertas from "./rutas/alertas.routes.js";
import { inicializarBD } from "./db/index.js";
import { recuperarSagasInterrumpidas } from "./saga/recuperacion.js";


const app = express();
app.set("trust proxy", 1);

const origenes = (
  process.env.CORS_ORIGINS ||
  "http://localhost:3000,https://monitoreo-sismos-exposicion-poblaci.vercel.app"
)
  .split(",")
  .map((origen) => origen.trim())
  .filter(Boolean);

app.use(cors({
  origin: origenes,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
}));

app.use(express.json());
app.get("/", (req, res) => {
  res.json({
    mensaje: "Backend funcionando correctamente",
    endpoints: [
      "/api/sismos",
      "/api/poblacion",
      "/api/sismos-poblacion"
    ]
  });
});
const wrap = (fn) => async (req, res) => {
  try { res.json(await fn(req)); }
  catch (e) { res.status(503).json({ error: "Servicio externo no disponible", detalle: e.message }); }
};
app.get("/api/sismos", wrap((req) => fetchSismos(Math.min(Number(req.query.limit) || 100, 500))));
app.get("/api/poblacion", wrap(() => fetchPoblacion()));
app.get("/api/sismos-poblacion", wrap(() => getExposicion()));
// Ruta anterior conservada para clientes existentes; los datos no estiman exposición al epicentro.
app.get("/api/exposicion", wrap(() => getExposicion()));
app.use("/api/auth", rutasAuth);
app.use("/api/alertas", rutasAlertas);
app.use("/api", rutasSaga);
const PORT = process.env.PORT || 4000;
app.listen(PORT, () => {
  console.log(`Backend en http://localhost:${PORT}`);
  inicializarBD()
    .then((repo) => repo && recuperarSagasInterrumpidas(repo))
    .then((r) => r && r.length && console.log("Sagas recuperadas:", r))
    .catch((e) => console.error("Error al iniciar la base de datos:", e.message));
});
