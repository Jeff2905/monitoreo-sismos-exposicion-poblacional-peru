import React, { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { API_URL } from "../api.js";

const PASOS = {
  obtener_exposicion: "Obtener exposición (IGP + INEI)",
  analizar_sismos_fuertes: "Analizar sismos fuertes",
  guardar_reporte: "Guardar reporte en la base de datos",
  notificar_equipo: "Notificar al equipo (simulado)",
  publicar_reporte: "Publicar reporte",
};
const EVENTOS = {
  inicio: "Iniciado",
  ok: "Completado",
  fallo: "Falló",
  compensado: "Compensación ejecutada",
  sin_compensacion: "Sin compensación",
  compensacion_fallida: "Compensación fallida",
  compensado_en_recuperacion: "Compensado al recuperar",
};
const COLOR_EVENTO = {
  ok: "#1b7a3d",
  fallo: "#b91c1c",
  compensado: "#b45309",
  compensado_en_recuperacion: "#7c3aed",
  compensacion_fallida: "#b91c1c",
  sin_compensacion: "#6b7280",
  inicio: "#6b7280",
};
const ESTADOS = {
  completada: ["Completada", "#1b7a3d"],
  compensada: ["Revertida", "#b45309"],
  en_curso: ["En curso", "#1d4ed8"],
  interrumpida_compensada: ["Interrumpida y revertida", "#7c3aed"],
  compensacion_incompleta: ["Compensación incompleta", "#b91c1c"],
};

const fmtFecha = (iso) => (iso ? new Date(iso).toLocaleString("es-PE") : "-");
const fmtNum = (n) => (n == null ? "-" : Number(n).toLocaleString("es-PE"));
const corto = (id) => (id ? String(id).slice(0, 14) : "-");

const caja = { border: "1px solid #d9dde3", borderRadius: 8, padding: 16, background: "#fff" };
const th = { textAlign: "left", padding: "6px 8px", borderBottom: "2px solid #333", fontSize: 13 };
const td = { padding: "6px 8px", borderBottom: "1px solid #eee", fontSize: 13 };
const insignia = (texto, color) => (
  <span style={{ color, border: `1px solid ${color}`, borderRadius: 10, padding: "1px 8px", fontSize: 12 }}>{texto}</span>
);

export default function PanelSagaDB() {
  const [salud, setSalud] = useState(null);
  const [reportes, setReportes] = useState([]);
  const [ejecuciones, setEjecuciones] = useState([]);
  const [form, setForm] = useState({ magnitudMinima: 4.5, fallar: "" });
  const [ejecutando, setEjecutando] = useState(false);
  const [resultado, setResultado] = useState(null);
  const [error, setError] = useState(null);
  const [detalle, setDetalle] = useState(null);
  const [token, setToken] = useState(() => sessionStorage.getItem("saga_token"));
  const [usuario, setUsuario] = useState("");
  const [authCargando, setAuthCargando] = useState(Boolean(sessionStorage.getItem("saga_token")));
  const [loginError, setLoginError] = useState("");
  const [credenciales, setCredenciales] = useState({ usuario: "", contrasena: "" });

  const cerrarSesion = useCallback(() => {
    sessionStorage.removeItem("saga_token");
    setToken(null);
    setUsuario("");
  }, []);

  const cargar = useCallback(async () => {
    if (!API_URL) {
      setSalud({ baseDeDatos: "sin_api" });
      return;
    }
    const [s, r, e] = await Promise.allSettled([
      axios.get(`${API_URL}/api/salud`),
      axios.get(`${API_URL}/api/reportes`),
      axios.get(`${API_URL}/api/sagas`),
    ]);
    setSalud(s.status === "fulfilled" ? s.value.data : { baseDeDatos: "error" });
    setReportes(r.status === "fulfilled" && Array.isArray(r.value.data) ? r.value.data : []);
    setEjecuciones(e.status === "fulfilled" && Array.isArray(e.value.data) ? e.value.data : []);
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

  useEffect(() => {
    if (!token || !API_URL) {
      setAuthCargando(false);
      return;
    }
    setAuthCargando(true);
    axios.get(`${API_URL}/api/auth/me`, { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => setUsuario(res.data.usuario))
      .catch(() => cerrarSesion())
      .finally(() => setAuthCargando(false));
  }, [token, cerrarSesion]);

  const iniciarSesion = async (event) => {
    event.preventDefault();
    setLoginError("");
    setAuthCargando(true);
    try {
      const res = await axios.post(`${API_URL}/api/auth/login`, credenciales);
      sessionStorage.setItem("saga_token", res.data.token);
      setToken(res.data.token);
      setUsuario(res.data.usuario);
      setCredenciales({ usuario: "", contrasena: "" });
    } catch (err) {
      setLoginError(err.response?.data?.error || "No se pudo iniciar sesión con el backend.");
    } finally {
      setAuthCargando(false);
    }
  };

  const ejecutar = async () => {
    setEjecutando(true);
    setError(null);
    setDetalle(null);
    try {
      const params = { magnitudMinima: form.magnitudMinima };
      if (form.fallar) params.fallar = form.fallar;
      const res = await axios.post(`${API_URL}/api/reportes`, null, {
        params,
        headers: { Authorization: `Bearer ${token}` },
      });
      setResultado(res.data);
    } catch (err) {
      // Una saga revertida responde 500 con la bitácora; otros errores traen { error }
      if (err.response?.status === 401) {
        cerrarSesion();
        setLoginError("La sesión venció. Inicia sesión nuevamente.");
      } else if (err.response?.data?.bitacora) setResultado(err.response.data);
      else {
        setResultado(null);
        setError(err.response?.data?.error || err.message);
      }
    } finally {
      setEjecutando(false);
      await cargar();
    }
  };

  const verBitacora = async (id) => {
    try {
      const res = await axios.get(`${API_URL}/api/sagas/${id}`);
      setDetalle(res.data);
    } catch (err) {
      setError(err.response?.data?.error || err.message);
    }
  };

  const bd = salud?.baseDeDatos;
  const estadoBD =
    bd === "conectada"
      ? insignia("Base de datos conectada (PostgreSQL)", "#1b7a3d")
      : bd === "sin_api"
      ? insignia("Configura REACT_APP_API_URL en Vercel", "#b45309")
      : bd === "no_configurada"
      ? insignia("Sin base de datos: falta DATABASE_URL en el backend", "#b45309")
      : insignia("Base de datos no disponible", "#b91c1c");

  return (
    <section style={{ fontFamily: "sans-serif", maxWidth: 1100, margin: "24px auto", padding: "0 16px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
        <div>
          <div style={{ fontSize: 12, color: "#555" }}>PATRÓN SAGA · BASE DE DATOS</div>
          <h2 style={{ margin: "4px 0" }}>Reportes de sismos fuertes</h2>
        </div>
        <div>{estadoBD}</div>
      </div>
      <p style={{ color: "#444", fontSize: 14 }}>
        La saga obtiene la exposición, analiza los sismos que superan la magnitud mínima, guarda el reporte, registra la
        notificación y lo publica. Cada paso y cada compensación se guardan en la base de datos.
      </p>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 16 }}>
        <div style={caja}>
          {!usuario ? (
            <form onSubmit={iniciarSesion}>
              <h3 style={{ marginTop: 0 }}>Acceso autorizado</h3>
              <label style={{ display: "block", fontSize: 13 }}>
                Usuario
                <input required autoComplete="username" value={credenciales.usuario}
                  onChange={(e) => setCredenciales({ ...credenciales, usuario: e.target.value })}
                  style={{ display: "block", boxSizing: "border-box", width: "100%", padding: 8, margin: "4px 0 12px" }} />
              </label>
              <label style={{ display: "block", fontSize: 13 }}>
                Contraseña
                <input required type="password" autoComplete="current-password" value={credenciales.contrasena}
                  onChange={(e) => setCredenciales({ ...credenciales, contrasena: e.target.value })}
                  style={{ display: "block", boxSizing: "border-box", width: "100%", padding: 8, margin: "4px 0 12px" }} />
              </label>
              <button type="submit" disabled={authCargando || !API_URL} style={{ padding: "8px 16px" }}>
                {authCargando ? "Verificando…" : "Iniciar sesión"}
              </button>
              {loginError && <p role="alert" style={{ color: "#b91c1c", fontSize: 13 }}>{loginError}</p>}
            </form>
          ) : (
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <h3 style={{ marginTop: 0 }}>Sesión autorizada: {usuario}</h3>
              <button type="button" onClick={cerrarSesion}>Cerrar sesión</button>
            </div>
          )}
          {usuario && <>
          <h3 style={{ marginTop: 0 }}>Ejecutar una saga</h3>
          <label style={{ fontSize: 13 }}>
            Magnitud mínima (2 a 9)
            <input
              type="number" step="0.1" min="2" max="9" value={form.magnitudMinima}
              onChange={(e) => setForm({ ...form, magnitudMinima: e.target.value })}
              style={{ display: "block", width: "100%", padding: 6, margin: "4px 0 12px" }}
            />
          </label>
          <label style={{ fontSize: 13 }}>
            Prueba de funcionamiento
            <select
              value={form.fallar} onChange={(e) => setForm({ ...form, fallar: e.target.value })}
              style={{ display: "block", width: "100%", padding: 6, margin: "4px 0 12px" }}
            >
              <option value="">Ejecución normal</option>
              <option value="guardar">Simular error al guardar</option>
              <option value="notificar">Simular error al notificar</option>
              <option value="publicar">Simular error al publicar (muestra compensaciones)</option>
            </select>
          </label>
          <button onClick={ejecutar} disabled={ejecutando || bd !== "conectada"} style={{ padding: "8px 16px" }}>
            {ejecutando ? "Ejecutando…" : "Generar reporte"}
          </button>
          {error && <p style={{ color: "#b91c1c", fontSize: 13 }}>{error}</p>}
          {resultado && (
            <div style={{ marginTop: 12, fontSize: 13 }}>
              {resultado.ok
                ? insignia("Saga completada", "#1b7a3d")
                : insignia(`Saga revertida en: ${PASOS[resultado.pasoFallido] || resultado.pasoFallido}`, "#b45309")}
              {resultado.reporte && (
                <p style={{ margin: "8px 0 0" }}>
                  Sismos ≥ M{resultado.reporte.magnitudMinima}: <b>{resultado.reporte.sismosFuertes}</b> · Población en
                  los departamentos afectados: <b>{fmtNum(resultado.reporte.poblacionExpuesta)}</b>
                  <br />
                  Departamentos: {resultado.reporte.departamentosAfectados.join(", ") || "ninguno"}
                  {resultado.reporte.datosDesactualizados && (
                    <span style={{ color: "#b45309" }}> · datos desactualizados</span>
                  )}
                </p>
              )}
            </div>
          )}
          </>}
        </div>

        <div style={caja}>
          <h3 style={{ marginTop: 0 }}>Bitácora de la última ejecución</h3>
          {!resultado && <p style={{ fontSize: 13, color: "#666" }}>Ejecuta una saga para ver sus pasos.</p>}
          {resultado?.bitacora?.map((e, i) => (
            <div key={i} style={{ display: "flex", justifyContent: "space-between", ...td }}>
              <span>
                {PASOS[e.paso] || e.paso}
                {e.detalle && <div style={{ fontSize: 11, color: "#777" }}>{e.detalle}</div>}
              </span>
              <span style={{ color: COLOR_EVENTO[e.evento] }}>{EVENTOS[e.evento] || e.evento}</span>
            </div>
          ))}
        </div>
      </div>

      <div style={{ ...caja, marginTop: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h3 style={{ margin: 0 }}>Historial de ejecuciones ({ejecuciones.length})</h3>
          <button onClick={cargar}>Actualizar</button>
        </div>
        <p style={{ fontSize: 12, color: "#666" }}>
          Guardado en PostgreSQL: se conserva aunque el servidor se reinicie. Si una ejecución queda a medias, al
          arrancar el servidor se compensa y se marca como interrumpida.
        </p>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={th}>ID</th><th style={th}>Estado</th><th style={th}>Paso fallido</th>
                <th style={th}>Inicio</th><th style={th}>Fin</th><th style={th}></th>
              </tr>
            </thead>
            <tbody>
              {ejecuciones.map((e) => {
                const [texto, color] = ESTADOS[e.estado] || [e.estado, "#555"];
                return (
                  <tr key={e.id}>
                    <td style={td}>{corto(e.id)}</td>
                    <td style={td}>{insignia(texto, color)}</td>
                    <td style={td}>{PASOS[e.pasoFallido] || e.pasoFallido || "-"}</td>
                    <td style={td}>{fmtFecha(e.inicio)}</td>
                    <td style={td}>{fmtFecha(e.fin)}</td>
                    <td style={td}><button onClick={() => verBitacora(e.id)}>Ver bitácora</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {detalle && (
          <div style={{ marginTop: 12, background: "#f7f8fa", padding: 12, borderRadius: 6 }}>
            <b>Bitácora de {corto(detalle.id)}</b>
            {detalle.eventos.map((e) => (
              <div key={e.orden} style={{ fontSize: 13, display: "flex", gap: 12 }}>
                <span style={{ color: "#777", minWidth: 150 }}>{fmtFecha(e.hora)}</span>
                <span style={{ minWidth: 230 }}>{PASOS[e.paso] || e.paso}</span>
                <span style={{ color: COLOR_EVENTO[e.evento] }}>{EVENTOS[e.evento] || e.evento}</span>
                {e.detalle && <span style={{ color: "#777" }}>{e.detalle}</span>}
              </div>
            ))}
          </div>
        )}
      </div>

      <div style={{ ...caja, marginTop: 16 }}>
        <h3 style={{ marginTop: 0 }}>Reportes guardados ({reportes.length})</h3>
        <p style={{ fontSize: 12, color: "#666" }}>
          “Población expuesta” suma la población total de los departamentos con al menos un sismo sobre la magnitud
          mínima. Es una cota superior, no el número de personas que lo sintieron.
        </p>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={th}>ID</th><th style={th}>Estado</th><th style={th}>M mín.</th>
                <th style={th}>Sismos fuertes</th><th style={th}>Población expuesta</th>
                <th style={th}>Datos</th><th style={th}>Creado</th>
              </tr>
            </thead>
            <tbody>
              {reportes.map((r) => (
                <tr key={r.id}>
                  <td style={td}>{corto(r.id)}</td>
                  <td style={td}>{r.estado}</td>
                  <td style={td}>{r.magnitudMinima ?? "-"}</td>
                  <td style={td}>{r.sismosFuertes ?? "-"}</td>
                  <td style={td}>{fmtNum(r.poblacionExpuesta)}</td>
                  <td style={td}>{r.datosDesactualizados ? "desactualizados" : "vigentes"}</td>
                  <td style={td}>{fmtFecha(r.creado)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
