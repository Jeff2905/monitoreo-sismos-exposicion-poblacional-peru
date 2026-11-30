import pg from "pg";
import { crearRepo } from "./repo.js";
import { datosError, logEvento } from "../logger.js";

let repo = null;
let listo = null;
let pool = null;

export const dbConfigurada = () => Boolean(process.env.DATABASE_URL);

export function connectionStringSinOpcionesTLS(connectionString) {
  const url = new URL(connectionString);
  url.searchParams.delete("sslmode");
  return url.toString();
}

function getRepo() {
  if (!dbConfigurada()) return null;
  if (!repo) {
    const url = process.env.DATABASE_URL;
    const host = new URL(url).hostname;
    const local = host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
    pool = new pg.Pool({
      // Evita que sslmode=require del URI reemplace la verificación del certificado configurada aquí.
      connectionString: connectionStringSinOpcionesTLS(url),
      ssl: local ? false : { rejectUnauthorized: true },
      max: 5,
      connectionTimeoutMillis: 15000,
      idleTimeoutMillis: 30000,
    });
    // Captura errores de clientes inactivos y conserva la verificación TLS en conexiones remotas.
    pool.on("error", (error) => logEvento("error", "pool_postgres_error", { error: datosError(error) }));
    repo = crearRepo(pool);
  }
  return repo;
}

// Devuelve el repositorio con el esquema ya creado (o null si no hay DATABASE_URL). Se reintenta si falla.
export function repoListo() {
  if (!dbConfigurada()) return Promise.resolve(null);
  if (!listo) {
    listo = getRepo()
      .inicializar()
      .then(() => getRepo())
      .catch((e) => {
        listo = null;
        throw e;
      });
  }
  return listo;
}

export async function inicializarBD() {
  const r = await repoListo();
  if (r) logEvento("info", "base_datos_lista", { schema: "verified" });
  return r;
}

export async function cerrarBD() {
  const poolActual = pool;
  pool = null;
  repo = null;
  listo = null;
  if (poolActual) await poolActual.end();
}
