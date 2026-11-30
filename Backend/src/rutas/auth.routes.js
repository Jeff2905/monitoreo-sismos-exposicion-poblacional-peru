import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { createHmac, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { repoListo } from "../db/index.js";
import { enviarCodigoVerificacion } from "../services/email.service.js";

const router = Router();
const duracionToken = "24h";
const duracionVerificacionMs = 24 * 60 * 60_000;
const limitePrueba = 2;
const intentosEnvio = new Map();
const intentosLogin = new Map();

const jwtConfigurado = () => typeof process.env.JWT_SECRET === "string" && process.env.JWT_SECRET.length >= 32;
const normalizarEmail = (email) => String(email || "").trim().toLowerCase();
const emailValido = (email) => email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const usuarioPublico = (u) => ({ id: u.id, email: u.email, nombre: u.nombre });
const hashCodigo = (email, codigo) => createHmac("sha256", process.env.JWT_SECRET).update(`${email}:${codigo}`).digest("hex");

function igualSeguro(a, b) {
  const aa = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return aa.length === bb.length && timingSafeEqual(aa, bb);
}

function limitarEnvio(email) {
  const ahora = Date.now();
  for (const [clave, valor] of intentosEnvio) if (valor.vence <= ahora) intentosEnvio.delete(clave);
  const actual = intentosEnvio.get(email) || { cantidad: 0, vence: ahora + 15 * 60_000 };
  if (actual.cantidad >= 3) return false;
  actual.cantidad += 1;
  intentosEnvio.set(email, actual);
  return true;
}

function permitirLogin(email) {
  const ahora = Date.now();
  for (const [clave, valor] of intentosLogin) if (valor.vence <= ahora) intentosLogin.delete(clave);
  const actual = intentosLogin.get(email) || { cantidad: 0, vence: ahora + 15 * 60_000 };
  if (actual.cantidad >= 10) return false;
  actual.cantidad += 1;
  intentosLogin.set(email, actual);
  return true;
}

function tokenDesdeRequest(req, res) {
  const cabecera = String(req.headers.authorization || "");
  if (!cabecera) return null;
  const [tipo, token, extra] = cabecera.split(" ");
  if (tipo !== "Bearer" || !token || extra) {
    res.status(401).json({ ok: false, error: "Formato de autenticación inválido" });
    return false;
  }
  if (!jwtConfigurado()) {
    res.status(503).json({ ok: false, error: "Autenticación no configurada en el backend" });
    return false;
  }
  try {
    return jwt.verify(token, process.env.JWT_SECRET, { issuer: "monitoreo-sismos", audience: "saga-reportes" });
  } catch {
    res.status(401).json({ ok: false, error: "Sesión inválida o vencida; vuelve a verificar tu correo" });
    return false;
  }
}

function emitirTokenPrueba(email) {
  return jwt.sign({ email, tipo: "prueba" }, process.env.JWT_SECRET, {
    subject: email, expiresIn: duracionToken, issuer: "monitoreo-sismos", audience: "saga-reportes",
  });
}

function emitirTokenCuenta(usuario) {
  return jwt.sign({ email: usuario.email, nombre: usuario.nombre, tipo: "cuenta" }, process.env.JWT_SECRET, {
    subject: usuario.id, expiresIn: "8h", issuer: "monitoreo-sismos", audience: "saga-reportes",
  });
}

export function autenticarSaga(req, res, next) {
  const claims = tokenDesdeRequest(req, res);
  if (claims?.tipo === "cuenta") {
    req.usuarioSaga = claims;
    return next();
  }
  if (!res.headersSent) res.status(claims ? 403 : 401).json({ ok: false, error: "Inicia sesión con una cuenta para consultar el historial de Saga" });
}

export function permitirReporte(req, res, next) {
  const claims = tokenDesdeRequest(req, res);
  if (claims?.tipo === "cuenta") {
    req.usuarioSaga = claims;
    return next();
  }
  if (claims?.tipo === "prueba" && emailValido(claims.email)) {
    req.emailPruebaSaga = claims.email;
    return next();
  }
  if (!res.headersSent) res.status(claims ? 403 : 401).json({ ok: false, error: "Verifica tu correo para usar los reportes de prueba" });
}

router.post("/codigo", async (req, res) => {
  if (!jwtConfigurado()) return res.status(503).json({ ok: false, error: "El backend no tiene JWT_SECRET configurado" });
  const email = normalizarEmail(req.body?.email);
  if (!emailValido(email)) return res.status(400).json({ ok: false, error: "Ingresa un correo electrónico válido" });
  if (!limitarEnvio(email)) return res.status(429).json({ ok: false, error: "Solicitaste varios códigos. Espera 15 minutos antes de pedir otro." });
  const codigo = String(randomInt(100000, 1000000));
  const ahora = new Date();
  try {
    const repo = await repoListo();
    if (!repo) return res.status(503).json({ ok: false, error: "Base de datos no configurada" });
    await repo.guardarCodigoVerificacion({ email, codigoHash: hashCodigo(email, codigo),
      vence: new Date(ahora.getTime() + 10 * 60_000).toISOString(), enviado: ahora.toISOString() });
    try {
      await enviarCodigoVerificacion(email, codigo);
    } catch {
      await repo.eliminarCodigoVerificacion(email);
      return res.status(503).json({ ok: false, error: "No se pudo enviar el correo. Revisa RESEND_API_KEY y EMAIL_FROM en Render." });
    }
    return res.json({ ok: true, mensaje: "Enviamos un código de seis dígitos. Vence en 10 minutos." });
  } catch {
    return res.status(503).json({ ok: false, error: "No se pudo iniciar la verificación del correo" });
  }
});

router.post("/verificar-codigo", async (req, res) => {
  if (!jwtConfigurado()) return res.status(503).json({ ok: false, error: "El backend no tiene JWT_SECRET configurado" });
  const email = normalizarEmail(req.body?.email);
  const codigo = String(req.body?.codigo || "").trim();
  if (!emailValido(email) || !/^\d{6}$/.test(codigo)) return res.status(400).json({ ok: false, error: "Correo o código inválido" });
  try {
    const repo = await repoListo();
    if (!repo) return res.status(503).json({ ok: false, error: "Base de datos no configurada" });
    const registro = await repo.codigoVerificacion(email);
    if (!registro || !registro.codigoHash || new Date(registro.vence).getTime() <= Date.now()) {
      return res.status(400).json({ ok: false, error: "El código venció o no existe. Solicita uno nuevo." });
    }
    if (registro.intentos >= 5) return res.status(429).json({ ok: false, error: "Se agotaron los intentos. Solicita otro código." });
    const esperado = Buffer.from(registro.codigoHash, "hex");
    const recibido = Buffer.from(hashCodigo(email, codigo), "hex");
    if (esperado.length !== recibido.length || !timingSafeEqual(esperado, recibido)) {
      await repo.aumentarIntentoCodigo(email);
      return res.status(401).json({ ok: false, error: "Código incorrecto" });
    }
    const verificadoHasta = new Date(Date.now() + duracionVerificacionMs).toISOString();
    await repo.marcarEmailVerificado(email, verificadoHasta);
    const existente = await repo.usuarioPorEmail(email);
    if (existente) return res.json({ ok: true, cuentaExistente: true, email, mensaje: "Correo verificado. Inicia sesión con tu cuenta." });
    const token = emitirTokenPrueba(email);
    const reportesUsados = await repo.pruebaPorId(email);
    return res.json({ ok: true, cuentaExistente: false, email, token,
      reportesUsados, reportesRestantes: Math.max(0, limitePrueba - reportesUsados),
      registroRequerido: reportesUsados >= limitePrueba });
  } catch {
    return res.status(503).json({ ok: false, error: "No se pudo verificar el correo" });
  }
});

router.get("/estado", async (req, res) => {
  const claims = tokenDesdeRequest(req, res);
  if (!claims) {
    if (!res.headersSent) res.status(401).json({ ok: false, error: "Verifica tu correo o inicia sesión" });
    return;
  }
  if (res.headersSent) return;
  if (claims.tipo === "cuenta") return res.json({ ok: true, tipo: "cuenta", usuario: { email: claims.email, nombre: claims.nombre } });
  if (claims.tipo !== "prueba" || !emailValido(claims.email)) return res.status(401).json({ ok: false, error: "Verifica tu correo para continuar" });
  try {
    const repo = await repoListo();
    if (!repo) return res.status(503).json({ ok: false, error: "Base de datos no configurada" });
    if (!await repo.emailVerificado(claims.email)) return res.status(401).json({ ok: false, error: "La verificación venció; verifica tu correo nuevamente" });
    const cuenta = await repo.usuarioPorEmail(claims.email);
    if (cuenta) return res.json({ ok: true, tipo: "login", email: claims.email });
    const reportesUsados = await repo.pruebaPorId(claims.email);
    return res.json({ ok: true, tipo: "prueba", email: claims.email, reportesUsados,
      reportesRestantes: Math.max(0, limitePrueba - reportesUsados), registroRequerido: reportesUsados >= limitePrueba });
  } catch {
    return res.status(503).json({ ok: false, error: "No se pudo consultar el estado de la prueba" });
  }
});

router.post("/registro", async (req, res) => {
  if (!jwtConfigurado()) return res.status(503).json({ ok: false, error: "El backend no tiene JWT_SECRET configurado" });
  const claims = tokenDesdeRequest(req, res);
  if (!claims) {
    if (!res.headersSent) res.status(401).json({ ok: false, error: "Verifica tu correo antes de crear una cuenta" });
    return;
  }
  if (res.headersSent) return;
  if (claims.tipo !== "prueba" || !emailValido(claims.email)) return res.status(403).json({ ok: false, error: "Verifica un correo antes de registrar una cuenta" });
  const nombre = typeof req.body?.nombre === "string" ? req.body.nombre.trim() : "";
  const contrasena = req.body?.contrasena;
  if (nombre.length < 2 || nombre.length > 80) return res.status(400).json({ ok: false, error: "El nombre debe tener entre 2 y 80 caracteres" });
  if (typeof contrasena !== "string" || contrasena.length < 12 || contrasena.length > 128) {
    return res.status(400).json({ ok: false, error: "La contraseña debe tener entre 12 y 128 caracteres" });
  }
  try {
    const repo = await repoListo();
    if (!repo) return res.status(503).json({ ok: false, error: "Base de datos no configurada" });
    if (!await repo.emailVerificado(claims.email)) return res.status(401).json({ ok: false, error: "Verifica tu correo nuevamente antes de crear la cuenta" });
    const usuario = { id: randomUUID(), email: claims.email, nombre,
      passwordHash: await bcrypt.hash(contrasena, 12), creado: new Date().toISOString() };
    await repo.crearUsuario(usuario);
    return res.status(201).json({ ok: true, email: usuario.email, mensaje: "Cuenta creada. Ya puedes iniciar sesión." });
  } catch (e) {
    if (e.code === "23505" || e.code === "ERR_SQLITE_CONSTRAINT_UNIQUE") return res.status(409).json({ ok: false, error: "Ya existe una cuenta con ese correo. Inicia sesión." });
    return res.status(503).json({ ok: false, error: "No se pudo crear la cuenta" });
  }
});

router.post("/login", async (req, res) => {
  if (!jwtConfigurado()) return res.status(503).json({ ok: false, error: "El backend no tiene JWT_SECRET configurado" });
  if (typeof req.body?.usuario === "string") {
    const usuario = req.body.usuario.trim();
    if (!process.env.SAGA_USERNAME || !process.env.SAGA_PASSWORD_HASH || !permitirLogin(usuario.toLowerCase())) {
      return res.status(401).json({ ok: false, error: "Usuario o contraseña incorrectos" });
    }
    const passwordOk = typeof req.body.contrasena === "string" && req.body.contrasena.length <= 128
      ? await bcrypt.compare(req.body.contrasena, process.env.SAGA_PASSWORD_HASH) : false;
    if (!igualSeguro(usuario, process.env.SAGA_USERNAME) || !passwordOk) {
      return res.status(401).json({ ok: false, error: "Usuario o contraseña incorrectos" });
    }
    const cuenta = { id: process.env.SAGA_USERNAME, email: process.env.SAGA_USERNAME, nombre: process.env.SAGA_USERNAME };
    intentosLogin.delete(usuario.toLowerCase());
    return res.json({ ok: true, token: emitirTokenCuenta(cuenta), usuario: usuarioPublico(cuenta), expiresIn: "8h" });
  }
  const email = normalizarEmail(req.body?.email);
  if (!emailValido(email)) return res.status(401).json({ ok: false, error: "Correo o contraseña incorrectos" });
  if (!permitirLogin(email)) return res.status(429).json({ ok: false, error: "Demasiados intentos para este correo. Espera 15 minutos." });
  try {
    const repo = await repoListo();
    if (!repo) return res.status(503).json({ ok: false, error: "Base de datos no configurada" });
    const usuario = await repo.usuarioPorEmail(email);
    const contrasena = req.body?.contrasena;
    const valido = usuario && typeof contrasena === "string" && contrasena.length <= 128
      ? await bcrypt.compare(contrasena, usuario.passwordHash) : false;
    if (!valido) return res.status(401).json({ ok: false, error: "Correo o contraseña incorrectos" });
    intentosLogin.delete(email);
    return res.json({ ok: true, token: emitirTokenCuenta(usuario), usuario: usuarioPublico(usuario), expiresIn: "8h" });
  } catch {
    return res.status(503).json({ ok: false, error: "No se pudo iniciar sesión" });
  }
});

router.get("/me", autenticarSaga, (req, res) => res.json({ ok: true, usuario: { id: req.usuarioSaga.sub, email: req.usuarioSaga.email, nombre: req.usuarioSaga.nombre } }));

export default router;
