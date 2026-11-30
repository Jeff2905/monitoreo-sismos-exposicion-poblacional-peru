// Esquema de la base de datos (PostgreSQL).
// SQL portable: sin tipos ni funciones propias de un motor, para poder probarlo tambien con SQLite.
export const ESQUEMA = [
  `CREATE TABLE IF NOT EXISTS reportes (
    id TEXT PRIMARY KEY,
    estado TEXT NOT NULL,
    creado TEXT NOT NULL,
    total_sismos INTEGER NOT NULL,
    zonas TEXT NOT NULL,
    magnitud_minima DOUBLE PRECISION NOT NULL,
    sismos_fuertes INTEGER NOT NULL,
    poblacion_expuesta INTEGER NOT NULL,
    departamentos_afectados TEXT NOT NULL,
    datos_generados TEXT,
    datos_desactualizados INTEGER NOT NULL DEFAULT 0,
    ejecucion_id TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS notificaciones (
    id TEXT PRIMARY KEY,
    reporte_id TEXT NOT NULL,
    estado TEXT NOT NULL,
    creado TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS saga_ejecuciones (
    id TEXT PRIMARY KEY,
    saga TEXT NOT NULL,
    estado TEXT NOT NULL,
    inicio TEXT NOT NULL,
    fin TEXT,
    paso_fallido TEXT,
    error TEXT,
    contexto TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS saga_eventos (
    id TEXT PRIMARY KEY,
    ejecucion_id TEXT NOT NULL,
    orden INTEGER NOT NULL,
    evento TEXT NOT NULL,
    paso TEXT NOT NULL,
    detalle TEXT,
    hora TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS usuarios (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    nombre TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    creado TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS saga_pruebas (
    id TEXT PRIMARY KEY,
    reportes INTEGER NOT NULL DEFAULT 0,
    actualizado TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS codigos_email (
    email TEXT PRIMARY KEY,
    codigo_hash TEXT,
    vence TEXT NOT NULL,
    intentos INTEGER NOT NULL DEFAULT 0,
    enviado TEXT NOT NULL,
    verificado_hasta TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_saga_eventos_ejecucion ON saga_eventos (ejecucion_id, orden)`,
  `CREATE INDEX IF NOT EXISTS idx_saga_ejecuciones_inicio ON saga_ejecuciones (inicio)`,
];
