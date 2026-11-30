import { repoListo } from "../db/index.js";
import { fetchSismos } from "./igp.service.js";
import { enviarAlertaSismoTelegram, estadoConfiguracionTelegram } from "./telegram.service.js";

const normalizar = (valor) => String(valor ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toUpperCase();

export function claveSismo(sismo) {
  const lat = sismo.lat == null ? "" : Number(sismo.lat).toFixed(4);
  const lon = sismo.lon == null ? "" : Number(sismo.lon).toFixed(4);
  return [String(sismo.fecha ?? ""), String(sismo.hora ?? ""), lat, lon, normalizar(sismo.referencia)].join("|");
}

export async function revisarSismosNuevos() {
  if (estadoConfiguracionTelegram() !== "configurado") {
    throw new Error("Configura TELEGRAM_BOT_TOKEN y TELEGRAM_CHAT_ID en Render antes de activar el monitor");
  }
  const repo = await repoListo();
  if (!repo) throw new Error("Base de datos no configurada: define DATABASE_URL en Render");
  const sismos = await fetchSismos(100);

  if (!await repo.lineaBaseSismosLista()) {
    await repo.guardarLineaBaseSismos(sismos, claveSismo);
    return { inicializado: true, sismosActuales: sismos.length, avisosEnviados: 0 };
  }

  let detectados = 0;
  for (const sismo of sismos) {
    if (await repo.registrarSismoPendiente(sismo, claveSismo(sismo))) detectados += 1;
  }

  const pendientes = await repo.sismosPendientes();
  let enviados = 0;
  for (const sismo of pendientes) {
    await enviarAlertaSismoTelegram(sismo);
    await repo.marcarSismoNotificado(sismo.clave);
    enviados += 1;
  }
  return { inicializado: false, sismosDetectados: detectados, avisosEnviados: enviados };
}
