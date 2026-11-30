import { Router } from "express";
import { timingSafeEqual } from "node:crypto";
import { revisarSismosNuevos } from "../services/monitor-sismos.service.js";

const router = Router();

function secretoValido(recibido, esperado) {
  const a = Buffer.from(String(recibido || ""));
  const b = Buffer.from(String(esperado || ""));
  return a.length === b.length && a.length >= 32 && timingSafeEqual(a, b);
}

router.post("/sismos/revisar", async (req, res) => {
  const secreto = process.env.SISMO_MONITOR_SECRET;
  if (typeof secreto !== "string" || secreto.length < 32) {
    return res.status(503).json({ ok: false, error: "Monitor automático no configurado" });
  }
  const autorizacion = String(req.headers.authorization || "");
  const recibido = autorizacion.startsWith("Bearer ") ? autorizacion.slice(7) : "";
  if (!secretoValido(recibido, secreto)) {
    return res.status(401).json({ ok: false, error: "No autorizado" });
  }

  try {
    return res.json({ ok: true, ...(await revisarSismosNuevos()) });
  } catch (error) {
    console.error("No se pudo revisar nuevos sismos:", error.message);
    return res.status(503).json({ ok: false, error: "No se pudo completar la revisión de sismos" });
  }
});

export default router;
