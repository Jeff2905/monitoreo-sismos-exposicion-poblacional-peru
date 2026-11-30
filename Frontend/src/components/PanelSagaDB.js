import React, { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { API_URL } from "../api.js";

const CLAVE_TOKEN = "monitoreo_sismos_token";
const PASOS = {
  obtener_exposicion: "Obtener sismos y población departamental",
  analizar_sismos_fuertes: "Analizar sismos fuertes",
  guardar_reporte: "Guardar reporte en PostgreSQL",
  notificar_equipo: "Registrar notificación",
  publicar_reporte: "Publicar reporte",
};
const EVENTOS = {
  inicio: "Iniciado", ok: "Completado", fallo: "Falló", compensado: "Compensado",
  sin_compensacion: "Sin compensación", compensacion_fallida: "Falló la compensación",
  compensado_en_recuperacion: "Compensado al recuperar",
};
const ESTADOS = {
  completada: ["Completada", "#1b7a3d"], compensada: ["Revertida", "#b45309"],
  en_curso: ["En curso", "#1d4ed8"], interrumpida_compensada: ["Interrumpida y revertida", "#7c3aed"],
  compensacion_incompleta: ["Compensación incompleta", "#b91c1c"],
};
const fecha = (iso) => iso ? new Date(iso).toLocaleString("es-PE") : "-";
const numero = (n) => n == null ? "-" : Number(n).toLocaleString("es-PE");
const corto = (id) => id ? String(id).slice(0, 14) : "-";
const badge = (texto, color) => <span className="status-pill" style={{ color, border: `1px solid ${color}` }}>{texto}</span>;

export default function PanelSagaDB() {
  const [token, setToken] = useState(() => sessionStorage.getItem(CLAVE_TOKEN));
  const [usuario, setUsuario] = useState(null);
  const [estadoDB, setEstadoDB] = useState(null);
  const [reportes, setReportes] = useState([]);
  const [ejecuciones, setEjecuciones] = useState([]);
  const [detalle, setDetalle] = useState(null);
  const [modalBitacora, setModalBitacora] = useState(false);
  const [cargandoBitacora, setCargandoBitacora] = useState(false);
  const [nombreUsuario, setNombreUsuario] = useState("");
  const [contrasena, setContrasena] = useState("");
  const [magnitudMinima, setMagnitudMinima] = useState("4.5");
  const [cargando, setCargando] = useState(false);
  const [ejecutando, setEjecutando] = useState(false);
  const [resultado, setResultado] = useState(null);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");

  const cerrarSesion = useCallback(() => {
    sessionStorage.removeItem(CLAVE_TOKEN);
    setToken(null); setUsuario(null); setReportes([]); setEjecuciones([]);
    setDetalle(null); setModalBitacora(false); setContrasena(""); setAviso(""); setError("");
  }, []);

  const cargar = useCallback(async () => {
    if (!API_URL) { setEstadoDB("sin_api"); return; }
    const salud = await Promise.allSettled([axios.get(`${API_URL}/api/salud`)]);
    if (salud[0].status === "fulfilled") {
      const estado = salud[0].value.data?.dependencias?.baseDeDatos ?? salud[0].value.data?.baseDeDatos;
      setEstadoDB(estado || "error");
    } else {
      setEstadoDB("error");
    }
    if (!token || !usuario) return;
    const [listaReportes, listaSagas] = await Promise.allSettled([
      axios.get(`${API_URL}/api/reportes`, { headers: { Authorization: `Bearer ${token}` } }),
      axios.get(`${API_URL}/api/sagas`, { headers: { Authorization: `Bearer ${token}` } }),
    ]);
    if (listaReportes.status === "fulfilled") setReportes(listaReportes.value.data);
    if (listaSagas.status === "fulfilled") setEjecuciones(listaSagas.value.data);
  }, [token, usuario]);

  useEffect(() => { cargar(); }, [cargar]);

  useEffect(() => {
    if (!token || !API_URL) return undefined;
    let cancelado = false;
    axios.get(`${API_URL}/api/auth/me`, { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => { if (!cancelado) setUsuario({ nombre: res.data.usuario }); })
      .catch(() => { if (!cancelado) cerrarSesion(); });
    return () => { cancelado = true; };
  }, [token, cerrarSesion]);

  const entrar = async (event) => {
    event.preventDefault(); setError(""); setAviso(""); setCargando(true);
    try {
      const res = await axios.post(`${API_URL}/api/auth/login`, { usuario: nombreUsuario, contrasena });
      sessionStorage.setItem(CLAVE_TOKEN, res.data.token);
      setToken(res.data.token); setUsuario({ nombre: res.data.usuario });
      setContrasena(""); setAviso("Sesión iniciada.");
    } catch (e) {
      setError(e.response?.data?.error || "No se pudo iniciar sesión. Revisa la conexión con el backend.");
    } finally { setCargando(false); }
  };

  const ejecutar = async () => {
    setEjecutando(true); setError(""); setAviso(""); setResultado(null);
    try {
      const res = await axios.post(`${API_URL}/api/reportes`, null, {
        params: { magnitudMinima }, headers: { Authorization: `Bearer ${token}` },
      });
      setResultado(res.data);
    } catch (e) {
      if (e.response?.status === 401) { cerrarSesion(); setError("La sesión venció. Inicia sesión nuevamente."); }
      else if (e.response?.data?.bitacora) setResultado(e.response.data);
      else setError(e.response?.data?.error || "No se pudo generar el reporte.");
    } finally { setEjecutando(false); await cargar(); }
  };

  const verBitacora = async (id) => {
    setDetalle(null); setModalBitacora(true); setCargandoBitacora(true); setError("");
    try {
      const res = await axios.get(`${API_URL}/api/sagas/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${token}` } });
      setDetalle(res.data);
    } catch (e) {
      setModalBitacora(false); setError(e.response?.data?.error || "No se pudo cargar la bitácora.");
    } finally { setCargandoBitacora(false); }
  };

  useEffect(() => {
    if (!modalBitacora) return undefined;
    const cerrarConEscape = (event) => { if (event.key === "Escape") setModalBitacora(false); };
    window.addEventListener("keydown", cerrarConEscape);
    return () => window.removeEventListener("keydown", cerrarConEscape);
  }, [modalBitacora]);

  const conectado = estadoDB === "conectada";
  const mensajeDB = estadoDB === "conectada" ? "Base de datos conectada" : estadoDB === "sin_api" ? "Falta REACT_APP_API_URL" : estadoDB === "no_configurada" ? "Falta DATABASE_URL" : "Base de datos no disponible";

  return (
    <section className="saga-section">
      <div className="saga-heading">
        <div><div className="section-kicker">Reportes sísmicos · Saga</div><h2>Generación de reportes</h2></div>
        {badge(mensajeDB, conectado ? "#1b7a3d" : "#b45309")}
      </div>
      <p style={{ color: "#444", fontSize: 14 }}>Inicia sesión como administrador para generar reportes y consultar el historial Saga.</p>

      {usuario ? (
        <>
          <div className="ui-card session-bar" style={{ marginBottom: 16, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <span>Sesión: <strong>{usuario.nombre}</strong></span>
            <button className="ui-button-secondary" type="button" onClick={cerrarSesion}>Cerrar sesión</button>
          </div>
          <div className="saga-grid">
            <div className="ui-card">
              <h3 style={{ marginTop: 0 }}>Ejecutar una saga</h3>
              <label className="ui-label">Magnitud mínima
                <input className="ui-input" type="number" min="0" max="9" step="0.1" value={magnitudMinima} onChange={(e) => setMagnitudMinima(e.target.value)} />
              </label>
              <button className="ui-button" onClick={ejecutar} disabled={ejecutando || !conectado}>{ejecutando ? "Ejecutando…" : "Generar reporte"}</button>
              {resultado && <div role="status" style={{ color: resultado.ok ? "#1b7a3d" : "#b91c1c" }}>
                <p>{resultado.ok ? `Reporte publicado: ${resultado.reporte?.id || "listo"}` : `Saga revertida: ${resultado.pasoFallido || resultado.error}`}</p>
                {resultado.ok && <p>Población total de los departamentos con sismos fuertes: {numero(resultado.reporte?.poblacionTotalDepartamentosConSismosFuertes)} personas. Es un total departamental, no una estimación de personas cerca de los epicentros.</p>}
              </div>}
              {resultado?.bitacora?.map((e, i) => <div className="event-row" key={`${e.paso}-${i}`}><span>{PASOS[e.paso] || e.paso}</span><strong>{EVENTOS[e.evento] || e.evento}</strong>{e.detalle && <small>{e.detalle}</small>}</div>)}
            </div>
            <div className="ui-card history-card">
              <div className="history-head"><h3>Historial Saga ({ejecuciones.length})</h3><button className="ui-button-secondary" onClick={cargar}>Actualizar</button></div>
              <p style={{ fontSize: 12, color: "#666" }}>Bitácoras y compensaciones guardadas en PostgreSQL.</p>
              <div className="table-scroll"><table className="data-table"><thead><tr>{["ID", "Estado", "Paso fallido", "Inicio", "Detalle"].map((t) => <th key={t}>{t}</th>)}</tr></thead>
                <tbody>{ejecuciones.map((e) => { const [texto, color] = ESTADOS[e.estado] || [e.estado, "#555"];
                  return <tr key={e.id}><td>{corto(e.id)}</td><td>{badge(texto, color)}</td><td>{PASOS[e.pasoFallido] || e.pasoFallido || "-"}</td><td>{fecha(e.inicio)}</td><td><button onClick={() => verBitacora(e.id)}>Ver bitácora</button></td></tr>;
                })}</tbody>
              </table></div>
            </div>
          </div>
          <div className="ui-card report-history"><h3>Reportes publicados ({reportes.length})</h3>
            <p className="auth-hint">La cifra suma la población total de cada departamento que registró un sismo por encima de la magnitud mínima. No estima la población cercana a los epicentros.</p>
            <div className="table-scroll"><table className="data-table"><thead><tr>{["ID", "Estado", "Magnitud mínima", "Sismos fuertes", "Población total en departamentos con sismos fuertes", "Fecha"].map((t) => <th key={t}>{t}</th>)}</tr></thead>
              <tbody>{reportes.map((r) => <tr key={r.id}><td>{corto(r.id)}</td><td>{r.estado}</td><td>{r.magnitudMinima}</td><td>{r.sismosFuertes}</td><td>{numero(r.poblacionTotalDepartamentosConSismosFuertes)}</td><td>{fecha(r.creado)}</td></tr>)}</tbody>
            </table></div>
          </div>
        </>
      ) : (
        <form className="ui-card auth-card" onSubmit={entrar}>
          <h3>Acceso al panel</h3>
          <label className="ui-label">Usuario
            <input className="ui-input" required autoComplete="username" value={nombreUsuario} onChange={(e) => setNombreUsuario(e.target.value)} />
          </label>
          <label className="ui-label">Contraseña
            <input className="ui-input" required type="password" autoComplete="current-password" value={contrasena} onChange={(e) => setContrasena(e.target.value)} />
          </label>
          <button className="ui-button" type="submit" disabled={cargando || !API_URL || !conectado}>{cargando ? "Ingresando…" : "Iniciar sesión"}</button>
          <p className="auth-hint">El mapa y los datos de población departamental permanecen disponibles sin iniciar sesión.</p>
        </form>
      )}

      {aviso && <p role="status" style={{ color: "#1b7a3d", textAlign: "center" }}>{aviso}</p>}
      {error && <p role="alert" style={{ color: "#b91c1c", textAlign: "center" }}>{error}</p>}
      {modalBitacora && <div className="saga-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setModalBitacora(false); }}>
        <section className="saga-modal" role="dialog" aria-modal="true" aria-labelledby="bitacora-titulo">
          <header className="saga-modal-header"><div><p className="section-kicker">Detalle de ejecución</p><h3 id="bitacora-titulo">Bitácora Saga {detalle ? `· ${corto(detalle.id)}` : ""}</h3></div>
            <button className="saga-modal-close" type="button" onClick={() => setModalBitacora(false)} aria-label="Cerrar bitácora">×</button></header>
          {cargandoBitacora ? <p className="modal-empty" role="status">Cargando pasos de la saga…</p> : detalle?.eventos?.length ? (
            <ol className="bitacora-list">{detalle.eventos.map((evento) => <li className="bitacora-item" key={evento.orden}><span className="bitacora-marker" aria-hidden="true" />
              <div className="bitacora-content"><div className="bitacora-event-head"><strong>{PASOS[evento.paso] || evento.paso}</strong>{badge(EVENTOS[evento.evento] || evento.evento, evento.evento === "fallo" ? "#b91c1c" : evento.evento === "compensado" ? "#b45309" : "#1b7a3d")}</div>
                <time>{fecha(evento.hora)}</time>{evento.detalle && <p>{evento.detalle}</p>}</div></li>)}</ol>
          ) : <p className="modal-empty">Esta ejecución todavía no tiene eventos registrados.</p>}
          <footer className="saga-modal-footer"><button className="ui-button-secondary" type="button" onClick={() => setModalBitacora(false)}>Cerrar</button></footer>
        </section>
      </div>}
    </section>
  );
}
