import pg from "pg";
import { crearRepo } from "./repo.js";

let repo = null;
let listo = null;

export const dbConfigurada = () => Boolean(process.env.DATABASE_URL);

function getRepo() {
  if (!dbConfigurada()) return null;
  if (!repo) {
    const url = process.env.DATABASE_URL;
    const local = /localhost|127\.0\.0\.1/.test(url);
    const pool = new pg.Pool({
      connectionString: url,
      ssl: local ? false : { rejectUnauthorized: false },
      max: 5,
      connectionTimeoutMillis: 15000,
      idleTimeoutMillis: 30000,
    });
    // Neon cierra las conexiones inactivas: sin este manejador, el error tumbaria el proceso.
    pool.on("error", (e) => console.error("Error en el pool de PostgreSQL:", e.message));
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
  if (!r) console.warn("DATABASE_URL no definida: las rutas de saga responderan 503");
  else console.log("Base de datos lista (esquema verificado)");
  return r;
}
