// Pruebas de la saga con base de datos. Usan SQLite en memoria (Node 22+) con las MISMAS sentencias SQL que PostgreSQL.
// Ejecutar desde Backend/:  node test/saga-db.test.mjs
import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
import { crearRepo } from "../src/db/repo.js";
import { generarReporte, analizarSismosFuertes, normalizarUmbral } from "../src/saga/reporte.saga.js";
import { recuperarSagasInterrumpidas } from "../src/saga/recuperacion.js";

// Adaptador con la misma interfaz que pg.Pool: query(sql, params) -> { rows }
function dbSqlite() {
  const db = new DatabaseSync(":memory:");
  return {
    async query(sql, params = []) {
      const stmt = db.prepare(sql.replace(/\$(\d+)/g, "?$1"));
      if (/^\s*SELECT/i.test(sql) || /\bRETURNING\b/i.test(sql)) return { rows: stmt.all(...params) };
      stmt.run(...params);
      return { rows: [] };
    },
  };
}

const exposicion = (extra = {}) => ({
  generado: "2026-11-19T00:00:00.000Z",
  desactualizado: false,
  zonas: [
    { departamento: "AREQUIPA", poblacion: 1000, sismos: 1, magnitudMax: 5.1 },
    { departamento: "PASCO", poblacion: 500, sismos: 1, magnitudMax: 3.9 },
    { departamento: "OCEANO", poblacion: null, sismos: 1, magnitudMax: 4.8 },
  ],
  sismos: [
    { departamento: "AREQUIPA", magnitud: 5.1 },
    { departamento: "PASCO", magnitud: 3.9 },
    { departamento: "OCÉANO", magnitud: 4.8 },
  ],
  ...extra,
});

const repo = crearRepo(dbSqlite());
await repo.inicializar();
await repo.inicializar(); // el esquema es idempotente
const deps = { repo, obtenerExposicion: async () => exposicion() };
let pruebas = 0;
const ok = (nombre) => console.log(`  OK  ${nombre}`) || pruebas++;

// 1) Camino normal
{
  const r = await generarReporte({ magnitudMinima: "4.5" }, deps);
  assert.equal(r.ok, true);
  assert.equal(r.reporte.estado, "publicado");
  assert.equal(r.reporte.sismosFuertes, 2); // 5.1 (Arequipa) y 4.8 (Oceano)
  assert.equal(r.reporte.poblacionExpuesta, 1000); // Oceano no tiene poblacion
  assert.deepEqual(r.reporte.departamentosAfectados, ["AREQUIPA", "OCEANO"]);
  assert.equal(r.reporte.datosDesactualizados, false);
  assert.deepEqual(r.bitacora.map((e) => e.evento), ["ok", "ok", "ok", "ok", "ok"]);
  const eventos = await repo.eventosDe(r.ejecucionId);
  assert.equal(eventos.filter((e) => e.evento === "inicio").length, 5); // "inicio" solo en la BD
  assert.equal((await repo.obtenerEjecucion(r.ejecucionId)).estado, "completada");
  ok("saga completa: reporte publicado, analisis y bitacora persistida");
}

// 2) Falla al publicar: se compensan notificar y guardar, en orden inverso
{
  const antes = await repo.listarReportes();
  const r = await generarReporte({ fallar: "publicar" }, deps);
  assert.equal(r.ok, false);
  assert.equal(r.pasoFallido, "publicar_reporte");
  const comp = r.bitacora.filter((e) => e.evento === "compensado").map((e) => e.paso);
  assert.deepEqual(comp, ["notificar_equipo", "guardar_reporte"]);
  assert.equal((await repo.listarReportes()).length, antes.length); // no queda reporte nuevo
  const ej = await repo.obtenerEjecucion(r.ejecucionId);
  assert.equal(ej.estado, "compensada");
  assert.equal((await repo.obtenerNotificacion(ej.contexto.notificacionId)).estado, "retractada");
  ok("falla al publicar: compensa en orden inverso y no queda reporte");
}

// 3) Falla al guardar y al notificar
{
  const antes = (await repo.listarReportes()).length;
  const g = await generarReporte({ fallar: "guardar" }, deps);
  assert.equal(g.pasoFallido, "guardar_reporte");
  assert.equal(g.bitacora.filter((e) => e.evento === "compensado").length, 0);
  const n = await generarReporte({ fallar: "notificar" }, deps);
  assert.deepEqual(n.bitacora.filter((e) => e.evento === "compensado").map((e) => e.paso), ["guardar_reporte"]);
  assert.equal((await repo.listarReportes()).length, antes);
  ok("falla al guardar / notificar: compensaciones correctas");
}

// 4) Datos desactualizados quedan registrados en el reporte
{
  const r = await generarReporte({}, { repo, obtenerExposicion: async () => exposicion({ desactualizado: true }) });
  assert.equal(r.reporte.datosDesactualizados, true);
  ok("el reporte guarda si los datos eran desactualizados");
}

// 5) Si falla la fuente de datos, la saga se revierte sin dejar nada
{
  const antes = (await repo.listarReportes()).length;
  const r = await generarReporte({}, { repo, obtenerExposicion: async () => { throw new Error("IGP caido"); } });
  assert.equal(r.ok, false);
  assert.equal(r.pasoFallido, "obtener_exposicion");
  assert.equal((await repo.listarReportes()).length, antes);
  ok("falla del IGP en el paso 1: no se guarda nada");
}

// 6) Recuperacion de una saga interrumpida (el servidor se cayo a mitad)
{
  const hace10min = new Date(Date.now() - 10 * 60_000).toISOString();
  await repo.iniciarEjecucion({ id: "sg-caida", saga: "generar_reporte_exposicion", inicio: hace10min,
    contexto: JSON.stringify({ reporteId: "rep-caida", notificacionId: "not-caida" }) });
  await repo.guardarReporte({ id: "rep-caida", estado: "borrador", creado: hace10min, totalSismos: 0, zonas: [],
    magnitudMinima: 4.5, sismosFuertes: 0, poblacionExpuesta: 0, departamentosAfectados: [] });
  await repo.crearNotificacion({ id: "not-caida", reporteId: "rep-caida", creado: hace10min });
  for (const [i, paso] of ["obtener_exposicion", "guardar_reporte", "notificar_equipo"].entries()) {
    await repo.registrarEvento("sg-caida", i, { evento: "inicio", paso, hora: hace10min });
  }
  // otra ejecucion reciente que NO debe tocarse
  await repo.iniciarEjecucion({ id: "sg-reciente", saga: "generar_reporte_exposicion", inicio: new Date().toISOString(), contexto: "{}" });

  const recuperadas = await recuperarSagasInterrumpidas(repo);
  assert.deepEqual(recuperadas, ["sg-caida"]);
  assert.equal(await repo.obtenerReporte("rep-caida"), null);
  assert.equal((await repo.obtenerNotificacion("not-caida")).estado, "retractada");
  assert.equal((await repo.obtenerEjecucion("sg-caida")).estado, "interrumpida_compensada");
  assert.equal((await repo.obtenerEjecucion("sg-reciente")).estado, "en_curso");
  assert.deepEqual((await recuperarSagasInterrumpidas(repo)), []); // ya no hay nada que recuperar
  ok("recuperacion: compensa la saga interrumpida y respeta la reciente");
}

// 7) Funciones puras
{
  assert.equal(normalizarUmbral(undefined), 4.5);
  assert.equal(normalizarUmbral(""), 4.5);
  assert.equal(normalizarUmbral("abc"), 4.5);
  assert.equal(normalizarUmbral(99), 9);
  assert.equal(normalizarUmbral("5.2"), 5.2);
  assert.equal(analizarSismosFuertes({ sismos: [], zonas: [] }, 4.5).sismosFuertes, 0);
  ok("umbral y analisis: valores limite");
}

// 8) El listado conserva la forma que usa el frontend
{
  const lista = await repo.listarReportes();
  const r = lista[0];
  for (const k of ["id", "estado", "creado", "totalSismos", "zonas"]) assert.ok(k in r, `falta ${k}`);
  assert.ok(Array.isArray(r.zonas));
  ok("GET /api/reportes mantiene id, estado, creado, totalSismos y zonas");
}

// 9) Cuota de prueba atómica y cuentas persistentes
{
  const idPrueba = "prueba-usuario-1";
  assert.equal(await repo.reservarReportePrueba(idPrueba, 2), 1);
  assert.equal(await repo.reservarReportePrueba(idPrueba, 2), 2);
  assert.equal(await repo.reservarReportePrueba(idPrueba, 2), null);
  assert.equal(await repo.pruebaPorId(idPrueba), 2);
  await repo.liberarReportePrueba(idPrueba);
  assert.equal(await repo.pruebaPorId(idPrueba), 1);

  await repo.crearUsuario({ id: "usuario-prueba", email: "prueba@example.com", nombre: "Prueba", passwordHash: "hash", creado: new Date().toISOString() });
  assert.equal((await repo.usuarioPorEmail("prueba@example.com")).nombre, "Prueba");
  assert.equal(await repo.usuarioPorEmail("no-existe@example.com"), null);
  const vence = new Date(Date.now() + 60_000).toISOString();
  await repo.guardarCodigoVerificacion({ email: "prueba@example.com", codigoHash: "hash-otp", vence, enviado: new Date().toISOString() });
  assert.equal((await repo.codigoVerificacion("prueba@example.com")).codigoHash, "hash-otp");
  await repo.aumentarIntentoCodigo("prueba@example.com");
  assert.equal((await repo.codigoVerificacion("prueba@example.com")).intentos, 1);
  await repo.marcarEmailVerificado("prueba@example.com", vence);
  assert.equal(await repo.emailVerificado("prueba@example.com"), true);
  ok("cuota, cuentas y estado de verificación de correo persistidos");
}

console.log(`\n${pruebas} pruebas pasaron`);
