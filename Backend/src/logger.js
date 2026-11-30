function limpiarMensaje(valor) {
  return String(valor || "Error sin detalle")
    .replace(/postgres(?:ql)?:\/\/[^\s]+/gi, "postgresql://[credenciales ocultas]")
    .replace(/https?:\/\/[^\s]+/gi, "[URL externa]")
    .slice(0, 500);
}

export function logEvento(nivel, evento, datos = {}) {
  const registro = { timestamp: new Date().toISOString(), level: nivel, event: evento, ...datos };
  const salida = JSON.stringify(registro);
  if (nivel === "error") console.error(salida);
  else if (nivel === "warn") console.warn(salida);
  else console.log(salida);
}

export function datosError(error) {
  return {
    name: error?.name || "Error",
    ...(error?.code ? { code: String(error.code).slice(0, 80) } : {}),
    message: limpiarMensaje(error?.message),
  };
}
