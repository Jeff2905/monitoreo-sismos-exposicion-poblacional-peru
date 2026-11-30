import React, { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { API_URL } from "../api.js";

const CLAVE_TOKEN = "monitoreo_sismos_token";
const PASOS = {
  obtener_exposicion: "Obtener exposición (IGP + INEI)",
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
const tarjeta = { border: "1px solid #d9dde3", borderRadius: 8, padding: 16, background: "#fff" };
const celda = { padding: "6px 8px", borderBottom: "1px solid #eee", fontSize: 13 };
const badge = (texto, color) => <span className="status-pill" style={{ color, border: `1px solid ${color}` }}>{texto}</span>;
const control = { display: "block", boxSizing: "border-box", width: "100%", padding: 8, margin: "4px 0 12px" };

export default function PanelSagaDB() {
  const [token, setToken] = useState(() => sessionStorage.getItem(CLAVE_TOKEN));
  const [usuario, setUsuario] = useState(null);
  const [modo, setModo] = useState(() => sessionStorage.getItem(CLAVE_TOKEN) ? "verificando" : "login");
  const [estadoDB, setEstadoDB] = useState(null);
  const [prueba, setPrueba] = useState(null);
  const [reportes, setReportes] = useState([]);
  const [ejecuciones, setEjecuciones] = useState([]);
  const [detalle, setDetalle] = useState(null);
  const [modalBitacora, setModalBitacora] = useState(false);
  const [cargandoBitacora, setCargandoBitacora] = useState(false);
  const [email, setEmail] = useState("");
  const [codigo, setCodigo] = useState("");
  const [registro, setRegistro] = useState({ nombre: "", contrasena: "" });
  const [contrasena, setContrasena] = useState("");
  const [magnitudMinima, setMagnitudMinima] = useState("4.5");
  const [cargando, setCargando] = useState(false);
  const [ejecutando, setEjecutando] = useState(false);
  const [resultado, setResultado] = useState(null);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");

  const cerrarSesion = useCallback(() => {
    sessionStorage.removeItem(CLAVE_TOKEN);
    setToken(null); setUsuario(null); setPrueba(null);
    setReportes([]); setEjecuciones([]); setDetalle(null); setModalBitacora(false);
    setModo("login"); setCodigo("");
    setAviso(""); setError("");
  }, []);

  const cargar = useCallback(async () => {
    if (!API_URL) { setEstadoDB("sin_api"); return; }
    const [salud] = await Promise.allSettled([axios.get(`${API_URL}/api/salud`)]);
    setEstadoDB(salud.status === "fulfilled" ? salud.value.data.baseDeDatos : "error");
    if (token && usuario) {
      const [listaReportes, listaSagas] = await Promise.allSettled([
        axios.get(`${API_URL}/api/reportes`, { headers: { Authorization: `Bearer ${token}` } }),
        axios.get(`${API_URL}/api/sagas`, { headers: { Authorization: `Bearer ${token}` } }),
      ]);
      if (listaReportes.status === "fulfilled") setReportes(listaReportes.value.data);
      if (listaSagas.status === "fulfilled") setEjecuciones(listaSagas.value.data);
    }
  }, [token, usuario]);

  useEffect(() => { cargar(); }, [cargar]);

  useEffect(() => {
    if (!token || !API_URL) return;
    setModo("verificando");
    let cancelado = false;
    axios.get(`${API_URL}/api/auth/me`, { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => {
        if (cancelado) return;
        const nombre = typeof res.data.usuario === "string"
          ? res.data.usuario
          : res.data.usuario?.nombre || res.data.usuario?.email || "Usuario";
        setUsuario({ nombre, email: nombre });
        setModo("cuenta");
      })
      .catch((e) => {
        if (cancelado) return;
        cerrarSesion();
        setError(e.response?.status === 401
          ? "La sesión anterior venció. Inicia sesión nuevamente."
          : "No se pudo validar la sesión con el backend. Intenta iniciar sesión nuevamente.");
      });
    return () => { cancelado = true; };
  }, [token, cerrarSesion]);

  useEffect(() => {
    if (token && !usuario && prueba?.tipo === "prueba" && prueba.registroRequerido) setModo("registro");
  }, [token, usuario, prueba]);

  const guardarToken = (nuevoToken) => {
    sessionStorage.setItem(CLAVE_TOKEN, nuevoToken);
    setToken(nuevoToken);
  };

  const solicitarCodigo = async (event) => {
    event.preventDefault(); setError(""); setAviso(""); setCargando(true);
    try {
      const res = await axios.post(`${API_URL}/api/auth/codigo`, { email });
      setEmail(email.trim().toLowerCase()); setModo("codigo"); setAviso(res.data.mensaje);
    } catch (e) { setError(e.response?.data?.error || "No se pudo enviar el código de verificación."); }
    finally { setCargando(false); }
  };

  const verificarCodigo = async (event) => {
    event.preventDefault(); setError(""); setAviso(""); setCargando(true);
    try {
      const res = await axios.post(`${API_URL}/api/auth/verificar-codigo`, { email, codigo });
      setEmail(res.data.email); setCodigo("");
      if (res.data.cuentaExistente) {
        setModo("login"); setAviso("Correo verificado. Inicia sesión con tu cuenta.");
      } else {
        setPrueba(res.data); guardarToken(res.data.token);
        setModo(res.data.registroRequerido ? "registro" : "prueba");
        setAviso("Correo verificado. Ya puedes usar tus reportes de prueba.");
      }
    } catch (e) { setError(e.response?.data?.error || "No se pudo verificar el código."); }
    finally { setCargando(false); }
  };

  const entrar = async (event) => {
    event.preventDefault(); setError(""); setAviso(""); setCargando(true);
    try {
      const res = await axios.post(`${API_URL}/api/auth/login`, { usuario: email, contrasena });
      guardarToken(res.data.token);
      const nombre = typeof res.data.usuario === "string" ? res.data.usuario : res.data.usuario?.nombre || email;
      setUsuario({ nombre, email: nombre }); setModo("cuenta");
      setContrasena(""); setAviso("Sesión iniciada.");
    } catch (e) { setError(e.response?.data?.error || "No se pudo iniciar sesión."); }
    finally { setCargando(false); }
  };

  const crearCuenta = async (event) => {
    event.preventDefault(); setError(""); setAviso(""); setCargando(true);
    try {
      const res = await axios.post(`${API_URL}/api/auth/registro`, registro, { headers: { Authorization: `Bearer ${token}` } });
      setRegistro({ nombre: "", contrasena: "" }); setContrasena(""); setModo("login");
      setAviso(res.data.mensaje || "Cuenta creada. Inicia sesión para continuar.");
    } catch (e) { setError(e.response?.data?.error || "No se pudo crear la cuenta."); }
    finally { setCargando(false); }
  };

  const ejecutar = async () => {
    setEjecutando(true); setError(""); setAviso(""); setResultado(null);
    try {
      const res = await axios.post(`${API_URL}/api/reportes`, null, {
        params: { magnitudMinima }, headers: { Authorization: `Bearer ${token}` },
      });
      setResultado(res.data);
    } catch (e) {
      if (e.response?.status === 401 && token) {
        cerrarSesion(); setError("La sesión venció. Inicia sesión nuevamente.");
      } else if (e.response?.data?.registroRequerido) {
        setPrueba((actual) => ({ ...(actual || {}), reportesRestantes: 0, registroRequerido: true }));
        setModo("registro");
      } else if (e.response?.data?.bitacora) setResultado(e.response.data);
      else setError(e.response?.data?.error || "No se pudo generar el reporte.");
    } finally { setEjecutando(false); await cargar(); }
  };

  const verBitacora = async (id) => {
    setDetalle(null); setModalBitacora(true); setCargandoBitacora(true); setError("");
    try {
      const res = await axios.get(`${API_URL}/api/sagas/${id}`, { headers: { Authorization: `Bearer ${token}` } });
      setDetalle(res.data);
    } catch (e) {
      setModalBitacora(false);
      setError(e.response?.data?.error || e.message);
    } finally { setCargandoBitacora(false); }
  };

  useEffect(() => {
    if (!modalBitacora) return undefined;
    const cerrarConEscape = (event) => { if (event.key === "Escape") setModalBitacora(false); };
    window.addEventListener("keydown", cerrarConEscape);
    return () => window.removeEventListener("keydown", cerrarConEscape);
  }, [modalBitacora]);

  const conectado = estadoDB === "conectada";
  const restantes = prueba?.reportesRestantes ?? 2;
  const mensajeDB = estadoDB === "conectada" ? "Neon conectado" : estadoDB === "sin_api" ? "Falta REACT_APP_API_URL" : estadoDB === "no_configurada" ? "Falta DATABASE_URL" : "Base de datos no disponible";

  return (
    <section className="saga-section">
      <div className="saga-heading">
        <div><div className="section-kicker">Reportes sísmicos · Saga</div><h2>Generación de reportes</h2></div>
        {badge(mensajeDB, conectado ? "#1b7a3d" : "#b45309")}
      </div>
      <p style={{ color: "#444", fontSize: 14 }}>Inicia sesión con una cuenta autorizada para generar reportes y consultar el historial completo de Saga.</p>

      {modo === "cuenta" && usuario ? (
        <>
          <div className="ui-card session-bar" style={{ ...tarjeta, marginBottom: 16, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <span>Sesión: <strong>{usuario.nombre}</strong> · {usuario.email}</span>
            <button className="ui-button-secondary" type="button" onClick={cerrarSesion}>Cerrar sesión</button>
          </div>
          <div className="saga-grid">
            <div className="ui-card" style={tarjeta}>
              <h3 style={{ marginTop: 0 }}>Ejecutar una saga</h3>
              <label style={{ display: "block", fontSize: 13 }}>Magnitud mínima
                <input type="number" min="0" max="9" step="0.1" value={magnitudMinima} onChange={(e) => setMagnitudMinima(e.target.value)} style={control} />
              </label>
              <button className="ui-button" onClick={ejecutar} disabled={ejecutando || !conectado}>{ejecutando ? "Ejecutando…" : "Generar reporte"}</button>
              {resultado && <p role="status" style={{ color: resultado.ok ? "#1b7a3d" : "#b91c1c" }}>{resultado.ok ? `Reporte publicado: ${resultado.reporte?.id || "listo"}` : `Saga revertida: ${resultado.pasoFallido || resultado.error}`}</p>}
              {resultado?.bitacora?.map((e, i) => <div key={i} style={{ ...celda, display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}><span>{PASOS[e.paso] || e.paso}{e.detalle && <small style={{ display: "block", marginTop: 4, color: "#69778e" }}>{e.detalle}</small>}</span><span>{EVENTOS[e.evento] || e.evento}</span></div>)}
            </div>
            <div className="ui-card history-card" style={tarjeta}>
              <div className="history-head"><h3 style={{ margin: 0 }}>Historial Saga ({ejecuciones.length})</h3><button className="ui-button-secondary" onClick={cargar}>Actualizar</button></div>
              <p style={{ fontSize: 12, color: "#666" }}>Bitácoras y compensaciones guardadas en PostgreSQL.</p>
              <div className="table-scroll"><table className="data-table" style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead><tr>{["ID", "Estado", "Paso fallido", "Inicio", "Detalle"].map((t) => <th key={t} style={{ ...celda, textAlign: "left" }}>{t}</th>)}</tr></thead>
                <tbody>{ejecuciones.map((e) => { const [texto, color] = ESTADOS[e.estado] || [e.estado, "#555"];
                  return <tr key={e.id}><td style={celda}>{corto(e.id)}</td><td style={celda}>{badge(texto, color)}</td><td style={celda}>{PASOS[e.pasoFallido] || e.pasoFallido || "-"}</td><td style={celda}>{fecha(e.inicio)}</td><td style={celda}><button onClick={() => verBitacora(e.id)}>Ver bitácora</button></td></tr>;
                })}</tbody>
              </table></div>
            </div>
          </div>
          <div className="ui-card report-history" style={{ ...tarjeta, marginTop: 16 }}><h3 style={{ marginTop: 0 }}>Reportes publicados ({reportes.length})</h3>
            <div className="table-scroll"><table className="data-table" style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead><tr>{["ID", "Estado", "Magnitud", "Sismos fuertes", "Población expuesta", "Fecha"].map((t) => <th key={t} style={{ ...celda, textAlign: "left" }}>{t}</th>)}</tr></thead>
              <tbody>{reportes.map((r) => <tr key={r.id}><td style={celda}>{corto(r.id)}</td><td style={celda}>{r.estado}</td><td style={celda}>{r.magnitudMinima}</td><td style={celda}>{r.sismosFuertes}</td><td style={celda}>{numero(r.poblacionExpuesta)}</td><td style={celda}>{fecha(r.creado)}</td></tr>)}</tbody>
            </table></div>
          </div>
        </>
      ) : modo === "verificando" ? (
        <div className="ui-card" style={tarjeta} role="status">Verificando sesión…</div>
      ) : modo === "prueba" ? (
        <div className="ui-card trial-card" style={{ ...tarjeta, maxWidth: 700, margin: "16px auto" }}>
          <h3 style={{ marginTop: 0 }}>Prueba gratis: {restantes} de 2 reportes restantes</h3>
          <label style={{ display: "block", fontSize: 13 }}>Magnitud mínima
            <input type="number" min="0" max="9" step="0.1" value={magnitudMinima} onChange={(e) => setMagnitudMinima(e.target.value)} style={control} />
          </label>
              <button className="ui-button" onClick={ejecutar} disabled={ejecutando || !conectado}>{ejecutando ? "Generando…" : "Generar reporte de prueba"}</button>
          {resultado?.ok && <p role="status" style={{ color: "#1b7a3d" }}>Reporte publicado. Te quedan {resultado.prueba?.reportesRestantes ?? restantes - 1} pruebas.</p>}
          <p style={{ fontSize: 12, color: "#666" }}>El historial y las tablas completas se desbloquean al crear una cuenta.</p>
          <button className="ui-button" type="button" onClick={() => setModo("registro")}>Crear cuenta</button>
          <button className="ui-button-secondary" type="button" onClick={() => setModo("login")}>Ya tengo cuenta</button>
        </div>
      ) : modo === "correo" || modo === "codigo" ? (
        <div className="ui-card auth-card" style={{ ...tarjeta, maxWidth: 560, margin: "16px auto" }}>
          <h3 style={{ marginTop: 0 }}>Verifica tu correo para empezar</h3>
          <p>Usamos el correo verificado para conservar tu cupo de dos reportes aunque cambies de navegador o dispositivo. No usamos la dirección IP para contar pruebas.</p>
          {modo === "correo" ? <form onSubmit={solicitarCodigo}>
            <label style={{ display: "block", fontSize: 13 }}>Correo electrónico
              <input required type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} style={control} />
            </label>
            <button className="ui-button" type="submit" disabled={cargando || !API_URL || !conectado}>{cargando ? "Enviando…" : "Enviar código"}</button>
            <button className="ui-button-secondary" type="button" onClick={() => setModo("login")}>Ya tengo cuenta</button>
          </form> : <form onSubmit={verificarCodigo}>
            <p>Enviamos un código a <strong>{email}</strong>. Vence en 10 minutos.</p>
            <label style={{ display: "block", fontSize: 13 }}>Código de seis dígitos
              <input required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength="6" value={codigo} onChange={(e) => setCodigo(e.target.value)} style={control} />
            </label>
            <button className="ui-button" type="submit" disabled={cargando || !conectado}>{cargando ? "Verificando…" : "Verificar y continuar"}</button>
            <button className="ui-button-secondary" type="button" onClick={() => setModo("correo")}>Cambiar correo</button>
          </form>}
        </div>
      ) : modo === "registro" ? (
        <div className="ui-card auth-card" style={{ ...tarjeta, maxWidth: 560, margin: "16px auto" }}>
          <h3 style={{ marginTop: 0 }}>Prueba terminada: crea tu cuenta</h3>
          <p>El correo verificado <strong>{email}</strong> ya usó sus dos reportes. Crea una contraseña para continuar y desbloquear las tablas Saga.</p>
          <form onSubmit={crearCuenta}>
            <label style={{ display: "block", fontSize: 13 }}>Nombre
              <input required minLength="2" maxLength="80" autoComplete="name" value={registro.nombre} onChange={(e) => setRegistro({ ...registro, nombre: e.target.value })} style={control} />
            </label>
            <label style={{ display: "block", fontSize: 13 }}>Contraseña (12 caracteres o más)
              <input required type="password" minLength="12" maxLength="128" autoComplete="new-password" value={registro.contrasena} onChange={(e) => setRegistro({ ...registro, contrasena: e.target.value })} style={control} />
            </label>
            <button className="ui-button" type="submit" disabled={cargando || !conectado || !token}>{cargando ? "Creando cuenta…" : "Registrar cuenta"}</button>
          </form>
          <button className="ui-button-secondary" type="button" onClick={() => setModo("login")} style={{ marginTop: 10 }}>Ya tengo una cuenta</button>
        </div>
      ) : (
        <div className="ui-card auth-card" style={{ ...tarjeta, maxWidth: 560, margin: "16px auto" }}>
          <h3 style={{ marginTop: 0 }}>Acceso al panel</h3>
          <form onSubmit={entrar}>
            <label style={{ display: "block", fontSize: 13 }}>Usuario
              <input required type="text" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} style={control} />
            </label>
            <label style={{ display: "block", fontSize: 13 }}>Contraseña
              <input required type="password" autoComplete="current-password" value={contrasena} onChange={(e) => setContrasena(e.target.value)} style={control} />
            </label>
            <button className="ui-button" type="submit" disabled={cargando || !API_URL || !conectado}>{cargando ? "Ingresando…" : "Iniciar sesión"}</button>
          </form>
          <p className="auth-hint">El mapa de exposición permanece disponible sin iniciar sesión.</p>
        </div>
      )}

      {aviso && <p role="status" style={{ color: "#1b7a3d", textAlign: "center" }}>{aviso}</p>}
      {error && <p role="alert" style={{ color: "#b91c1c", textAlign: "center" }}>{error}</p>}

      {modalBitacora && <div className="saga-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setModalBitacora(false); }}>
        <section className="saga-modal" role="dialog" aria-modal="true" aria-labelledby="bitacora-titulo">
          <header className="saga-modal-header">
            <div><p className="section-kicker">Detalle de ejecución</p><h3 id="bitacora-titulo">Bitácora Saga {detalle ? `· ${corto(detalle.id)}` : ""}</h3></div>
            <button className="saga-modal-close" type="button" onClick={() => setModalBitacora(false)} aria-label="Cerrar bitácora">×</button>
          </header>
          {cargandoBitacora ? <p className="modal-empty" role="status">Cargando pasos de la saga…</p> : detalle?.eventos?.length ? (
            <ol className="bitacora-list">{detalle.eventos.map((evento) => <li className="bitacora-item" key={evento.orden}>
              <span className="bitacora-marker" aria-hidden="true" />
              <div className="bitacora-content"><div className="bitacora-event-head"><strong>{PASOS[evento.paso] || evento.paso}</strong>{badge(EVENTOS[evento.evento] || evento.evento, evento.evento === "fallo" ? "#b91c1c" : evento.evento === "compensado" ? "#b45309" : "#1b7a3d")}</div>
                <time>{fecha(evento.hora)}</time>{evento.detalle && <p>{evento.detalle}</p>}
              </div>
            </li>)}</ol>
          ) : <p className="modal-empty">Esta ejecución todavía no tiene eventos registrados.</p>}
          <footer className="saga-modal-footer"><button className="ui-button-secondary" type="button" onClick={() => setModalBitacora(false)}>Cerrar</button></footer>
        </section>
      </div>}
    </section>
  );
}
