import { COMPENSACIONES } from "./compensaciones.js";

// Al arrancar el servidor: si hay sagas "en_curso" antiguas, el servidor se cayo a mitad de ejecucion.
// Se compensan (en orden inverso) todos los pasos que llegaron a iniciarse y la ejecucion se marca como interrumpida.
export async function recuperarSagasInterrumpidas(repo, { antiguedadMs = 60_000, ahora = Date.now() } = {}) {
  const pendientes = await repo.ejecucionesEnCurso();
  const recuperadas = [];
  for (const ej of pendientes) {
    if (ahora - new Date(ej.inicio).getTime() < antiguedadMs) continue; // podria seguir ejecutandose
    const eventos = await repo.eventosDe(ej.id);
    let orden = eventos.length ? Math.max(...eventos.map((e) => e.orden)) + 1 : 0;
    const iniciados = eventos.filter((e) => e.evento === "inicio").map((e) => e.paso);
    for (const paso of [...iniciados].reverse()) {
      const compensar = COMPENSACIONES[paso];
      if (!compensar) continue;
      await compensar(repo, ej.contexto);
      await repo.registrarEvento(ej.id, orden++, { evento: "compensado_en_recuperacion", paso, hora: new Date().toISOString() });
    }
    await repo.finalizarEjecucion(ej.id, {
      estado: "interrumpida_compensada",
      error: "ejecucion interrumpida: el servidor se reinicio antes de terminar",
      fin: new Date().toISOString(),
    });
    recuperadas.push(ej.id);
  }
  return recuperadas;
}
