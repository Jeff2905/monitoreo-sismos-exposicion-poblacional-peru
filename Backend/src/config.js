import { existsSync } from "node:fs";
import { resolve } from "node:path";

const ORIGENES_POR_DEFECTO = [
  "http://localhost:3000",
  "https://monitoreo-sismos-exposicion-poblaci.vercel.app",
];

function urlValida(valor, protocolos) {
  try {
    const url = new URL(valor);
    return protocolos.includes(url.protocol) && Boolean(url.hostname);
  } catch {
    return false;
  }
}

export function validarConfiguracion(env = process.env, cwd = process.cwd()) {
  const errores = [];
  const avisos = [];
  const puerto = env.PORT?.trim() || "4000";
  if (!/^\d+$/.test(puerto) || Number(puerto) < 1 || Number(puerto) > 65535) {
    errores.push("PORT debe ser un entero entre 1 y 65535");
  }

  if (!urlValida(env.IGP_SISMOS_URL, ["https:", "http:"])) {
    errores.push("IGP_SISMOS_URL debe ser una URL HTTP o HTTPS válida");
  }

  const timeout = Number(env.HTTP_TIMEOUT_MS || 8000);
  if (!Number.isFinite(timeout) || timeout <= 0) errores.push("HTTP_TIMEOUT_MS debe ser mayor que cero");
  const ttl = Number(env.CACHE_TTL_SECONDS || 300);
  if (!Number.isFinite(ttl) || ttl <= 0) errores.push("CACHE_TTL_SECONDS debe ser mayor que cero");
  const maxReportes = Number(env.MAX_REPORTES || 200);
  if (!Number.isInteger(maxReportes) || maxReportes <= 0) errores.push("MAX_REPORTES debe ser un entero mayor que cero");
  const timeoutCierre = Number(env.SHUTDOWN_TIMEOUT_MS || 20000);
  if (!Number.isFinite(timeoutCierre) || timeoutCierre <= 0) errores.push("SHUTDOWN_TIMEOUT_MS debe ser mayor que cero");

  const origenes = (env.CORS_ORIGINS || ORIGENES_POR_DEFECTO.join(","))
    .split(",").map((origen) => origen.trim()).filter(Boolean);
  if (!origenes.length || origenes.some((origen) => !urlValida(origen, ["https:", "http:"]) || new URL(origen).origin !== origen)) {
    errores.push("CORS_ORIGINS debe contener orígenes HTTP(S) válidos, separados por comas y sin rutas");
  }

  if (env.DATABASE_URL && !urlValida(env.DATABASE_URL, ["postgres:", "postgresql:"])) {
    errores.push("DATABASE_URL debe ser una URL PostgreSQL válida");
  } else if (env.DATABASE_URL) {
    const databaseUrl = new URL(env.DATABASE_URL);
    if (["sslcert", "sslkey", "sslrootcert", "sslpassword"].some((key) => databaseUrl.searchParams.has(key))) {
      errores.push("DATABASE_URL no admite certificados TLS de cliente; configure el certificado mediante el sistema de confianza del servidor");
    }
  } else {
    avisos.push("DATABASE_URL no configurada: reportes Saga y alertas automáticas estarán deshabilitados");
  }

  const camposAuth = ["SAGA_USERNAME", "SAGA_PASSWORD_HASH", "JWT_SECRET"];
  const authPresentes = camposAuth.filter((key) => Boolean(env[key]?.trim()));
  if (authPresentes.length && authPresentes.length !== camposAuth.length) {
    errores.push("SAGA_USERNAME, SAGA_PASSWORD_HASH y JWT_SECRET deben configurarse juntos");
  }
  if (env.SAGA_USERNAME && !env.SAGA_USERNAME.trim()) errores.push("SAGA_USERNAME no puede estar vacío");
  if (env.SAGA_PASSWORD_HASH && !/^\$2[aby]\$(?:0[4-9]|[12]\d|3[01])\$[./A-Za-z0-9]{53}$/.test(env.SAGA_PASSWORD_HASH)) {
    errores.push("SAGA_PASSWORD_HASH debe ser un hash bcrypt válido");
  }
  if (env.JWT_SECRET && env.JWT_SECRET.trim().length < 32) errores.push("JWT_SECRET debe tener al menos 32 caracteres no vacíos");
  if (env.JWT_SECRET && env.JWT_SECRET !== env.JWT_SECRET.trim()) errores.push("JWT_SECRET no debe tener espacios al inicio o al final");
  if (!authPresentes.length) avisos.push("Autenticación administrativa no configurada");

  if (env.DATABASE_URL && !authPresentes.length) avisos.push("Configura las variables de autenticación para habilitar el panel de reportes");

  const tokenTelegram = Boolean(env.TELEGRAM_BOT_TOKEN?.trim());
  const chatTelegram = Boolean(env.TELEGRAM_CHAT_ID?.trim());
  if (tokenTelegram !== chatTelegram) avisos.push("Las alertas Telegram requieren TELEGRAM_BOT_TOKEN y TELEGRAM_CHAT_ID");
  if (env.SISMO_MONITOR_SECRET && env.SISMO_MONITOR_SECRET.trim().length < 32) {
    errores.push("SISMO_MONITOR_SECRET debe tener al menos 32 caracteres no vacíos");
  }
  if (env.SISMO_MONITOR_SECRET && env.SISMO_MONITOR_SECRET !== env.SISMO_MONITOR_SECRET.trim()) {
    errores.push("SISMO_MONITOR_SECRET no debe tener espacios al inicio o al final");
  }
  if ((tokenTelegram || chatTelegram) && !env.SISMO_MONITOR_SECRET) {
    avisos.push("SISMO_MONITOR_SECRET no configurado: el monitor automático no podrá autenticarse");
  }

  const resourceId = env.INEI_RESOURCE_ID?.trim();
  if (resourceId) {
    if (!urlValida(env.INEI_DATASTORE_URL, ["https:", "http:"])) errores.push("INEI_DATASTORE_URL debe ser una URL HTTP(S) válida cuando se configura INEI_RESOURCE_ID");
    if (!env.INEI_FIELD_DEPARTAMENTO?.trim()) errores.push("INEI_FIELD_DEPARTAMENTO es obligatorio con INEI_RESOURCE_ID");
    if (!env.INEI_FIELD_POBLACION?.trim()) errores.push("INEI_FIELD_POBLACION es obligatorio con INEI_RESOURCE_ID");
  } else {
    const snapshot = env.INEI_SNAPSHOT_PATH?.trim() || "data/poblacion_departamental.json";
    if (!existsSync(resolve(cwd, snapshot))) errores.push("No se encuentra el snapshot INEI indicado por INEI_SNAPSHOT_PATH");
  }

  return { errores, avisos, origenes };
}
