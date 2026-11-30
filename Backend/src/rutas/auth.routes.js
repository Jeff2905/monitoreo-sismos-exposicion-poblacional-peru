import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { timingSafeEqual } from "node:crypto";

const router = Router();
const duracionToken = "8h";
const intentos = new Map();

export function authConfigurada() {
  return Boolean(process.env.SAGA_USERNAME && process.env.SAGA_PASSWORD_HASH && process.env.JWT_SECRET?.length >= 32);
}

function igualSeguro(a, b) {
  const aa = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return aa.length === bb.length && timingSafeEqual(aa, bb);
}

export function autenticarSaga(req, res, next) {
  if (!authConfigurada()) {
    return res.status(503).json({ ok: false, error: "Autenticación no configurada en el backend" });
  }
  const [tipo, token] = String(req.headers.authorization || "").split(" ");
  if (tipo !== "Bearer" || !token) {
    return res.status(401).json({ ok: false, error: "Inicia sesión para generar reportes" });
  }
  try {
    const claims = jwt.verify(token, process.env.JWT_SECRET, { issuer: "monitoreo-sismos", audience: "saga-reportes" });
    if (claims.sub !== process.env.SAGA_USERNAME) {
      return res.status(403).json({ ok: false, error: "Acceso reservado para el administrador" });
    }
    req.usuarioSaga = claims;
    return next();
  } catch {
    return res.status(401).json({ ok: false, error: "Sesión inválida o vencida; inicia sesión nuevamente" });
  }
}

router.post("/login", async (req, res) => {
  if (!authConfigurada()) {
    return res.status(503).json({ ok: false, error: "Configura SAGA_USERNAME, SAGA_PASSWORD_HASH y JWT_SECRET en Render" });
  }
  const ip = req.ip || "desconocida";
  const ahora = Date.now();
  for (const [clave, intento] of intentos) if (intento.vence < ahora) intentos.delete(clave);
  const intento = intentos.get(ip) || { cantidad: 0, vence: ahora + 15 * 60_000 };
  if (intento.cantidad >= 10) return res.status(429).json({ ok: false, error: "Demasiados intentos; espera 15 minutos" });

  const { usuario, contrasena } = req.body || {};
  const usuarioValido = typeof usuario === "string" && igualSeguro(usuario, process.env.SAGA_USERNAME);
  let contrasenaValida = false;
  try {
    if (typeof contrasena === "string" && contrasena.length <= 256) {
      contrasenaValida = await bcrypt.compare(contrasena, process.env.SAGA_PASSWORD_HASH);
    }
  } catch {
    return res.status(503).json({ ok: false, error: "La configuración de acceso no es válida" });
  }
  if (!usuarioValido || !contrasenaValida) {
    intento.cantidad += 1;
    intentos.set(ip, intento);
    return res.status(401).json({ ok: false, error: "Usuario o contraseña incorrectos" });
  }

  intentos.delete(ip);
  const token = jwt.sign({ sub: process.env.SAGA_USERNAME }, process.env.JWT_SECRET, {
    expiresIn: duracionToken,
    issuer: "monitoreo-sismos",
    audience: "saga-reportes",
  });
  return res.json({ ok: true, token, usuario: process.env.SAGA_USERNAME, expiresIn: duracionToken });
});

router.get("/me", autenticarSaga, (req, res) => res.json({ ok: true, usuario: req.usuarioSaga.sub }));

export default router;
