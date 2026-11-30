import React, { useEffect, useMemo, useRef, useState } from "react";
import { MapContainer, TileLayer, CircleMarker, Popup } from "react-leaflet";
import axios from "axios";
import PanelSagaDB from "./components/PanelSagaDB.js";
import { API_URL } from "./api.js";
import "./App.css";

const norm = (s) =>
  (s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toUpperCase();
const fmtFecha = (f) => (typeof f === "number" ? new Date(f).toLocaleDateString("es-PE") : f ?? "N/D");
const fmtNum = (n) => (n == null ? "Sin dato" : Number(n).toLocaleString("es-PE"));
const numero = (n) => Number(n || 0).toLocaleString("es-PE");
const claveSismo = (s) => [s.fecha, s.hora, s.lat, s.lon, s.magnitud, s.referencia].join("|");

export default function App() {
  const esAdmin = window.location.pathname.replace(/\/+$/, "") === "/admin";
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [seleccion, setSeleccion] = useState(null);
  const [avisoSismo, setAvisoSismo] = useState(null);
  const sismosConocidos = useRef(null);

  useEffect(() => {
    if (esAdmin) return undefined;
    if (!API_URL) {
      setError("Falta configurar REACT_APP_API_URL en Vercel con la URL pública del backend de Render.");
      return;
    }
    let activo = true;
    const actualizarExposicion = async () => {
      try {
        const res = await axios.get(`${API_URL}/api/sismos-poblacion`);
        if (!activo) return;
        const sismos = res.data.sismos || [];
        const previos = sismosConocidos.current;
        const nuevos = previos ? sismos.filter((s) => !previos.has(claveSismo(s))) : [];
        sismosConocidos.current = new Set(sismos.map(claveSismo));
        setData(res.data);
        setError(null);
        if (nuevos.length) setAvisoSismo({ cantidad: nuevos.length, sismo: nuevos[0] });
      } catch (err) {
        if (activo && !sismosConocidos.current) {
          setError(err.response?.data?.detalle || "No se pudo conectar con el backend. Revisa la URL y CORS.");
        }
      }
    };
    actualizarExposicion();
    const intervalo = window.setInterval(actualizarExposicion, 60_000);
    return () => { activo = false; window.clearInterval(intervalo); };
  }, [esAdmin]);

  const zonas = useMemo(
    () => [...(data?.zonas || [])].sort((a, b) => b.sismos - a.sismos || (b.poblacion || 0) - (a.poblacion || 0)),
    [data]
  );
  const sismosVisibles = useMemo(() => {
    const todos = data?.sismos || [];
    return seleccion ? todos.filter((s) => norm(s.departamento) === norm(seleccion)) : todos;
  }, [data, seleccion]);
  const magnitudMaxima = Math.max(0, ...(data?.sismos || []).map((s) => Number(s.magnitud) || 0));

  if (esAdmin) {
    return <main className="app-shell admin-shell">
      <header className="admin-topbar"><a className="admin-brand" href="/">MONITOREO <span>· PERÚ</span></a><a className="admin-back-link" href="/">← Volver al mapa público</a></header>
      <section className="admin-intro"><p className="section-kicker">Área administrativa</p><h1>Control de reportes Saga</h1><p>Acceso privado para ejecutar reportes y revisar su historial y bitácora.</p></section>
      <PanelSagaDB />
    </main>;
  }

  return (
    <main className="app-shell">
      <header className="hero">
        <div className="hero-copy">
          <span className="eyebrow">Observatorio sísmico · Perú</span>
          <h1 className="hero-title">Sismos y población departamental</h1>
          <p className="hero-subtitle">Actividad sísmica reciente y población total por departamento, presentadas por separado.</p>
          <a className="hero-admin-link" href="/admin">Acceso administrador <span aria-hidden="true">→</span></a>
        </div>
        <div className="hero-stamp" aria-hidden="true"><span>PE</span><i /></div>
      </header>

      <div className="dashboard-intro">
        <div><p className="section-kicker">Vista general</p><h2>Panorama sísmico</h2></div>
        <span className="source-chip"><i /> Fuentes IGP · INEI</span>
      </div>

      {avisoSismo && <aside className="quake-alert" role="status" aria-live="polite">
        <span className="quake-alert-icon" aria-hidden="true">!</span>
        <div><strong>{avisoSismo.cantidad === 1 ? "Nuevo sismo detectado" : `${avisoSismo.cantidad} sismos nuevos detectados`}</strong>
          <p>Magnitud {avisoSismo.sismo.magnitud ?? "N/D"} · {avisoSismo.sismo.departamento || avisoSismo.sismo.referencia || "Perú"} · {fmtFecha(avisoSismo.sismo.fecha)}</p>
        </div>
        <button type="button" onClick={() => setAvisoSismo(null)} aria-label="Cerrar aviso">×</button>
      </aside>}

      {data?.desactualizado && (
        <p role="status" className="notice">
          Se muestran los últimos datos disponibles; las fuentes externas no respondieron.
        </p>
      )}

      {data && <div className="stats-grid" aria-label="Resumen sísmico">
        <div className="stat-card"><span className="stat-label">Sismos recientes</span><strong className="stat-value">{numero(data.sismos.length)}</strong></div>
        <div className="stat-card"><span className="stat-label">Departamentos con datos</span><strong className="stat-value">{numero(data.zonas.length)}</strong></div>
        <div className="stat-card"><span className="stat-label">Magnitud máxima</span><strong className="stat-value">{magnitudMaxima ? magnitudMaxima.toFixed(1) : "—"}</strong></div>
      </div>}

      {error ? (
        <section role="alert" className="error-card">
          <strong>No se pudo cargar el mapa de sismos y población departamental.</strong>
          <p style={{ marginBottom: 0 }}>{error}</p>
        </section>
      ) : !data ? (
        <p role="status" className="loading-state">Cargando sismos del IGP y población departamental…</p>
      ) : (
        <section className="exposure-layout" aria-label="Mapa de sismos y población departamental">
          <div className="map-panel">
            <MapContainer center={[-9.19, -75.0]} zoom={5}>
              <TileLayer attribution="&copy; OpenStreetMap contributors" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
              {sismosVisibles.map((s, i) =>
                s.lat != null && s.lon != null ? (
                  <CircleMarker key={`${s.fecha}-${i}`} center={[s.lat, s.lon]} radius={(s.magnitud || 3) * 1.5}>
                    <Popup>
                      Magnitud: {s.magnitud ?? "N/D"} · Profundidad: {s.profundidad ?? "N/D"} km
                      <br />{s.departamento} · {fmtFecha(s.fecha)}<br />{s.referencia}
                    </Popup>
                  </CircleMarker>
                ) : null
              )}
            </MapContainer>
          </div>

          <aside className="exposure-panel">
            <p className="section-kicker">Resumen geográfico</p>
            <h2>Población y sismos por departamento</h2>
            <p className="panel-description">
              {data.sismos.length} sismos recientes del IGP. La población es el total departamental y no indica cuántas personas viven cerca de cada epicentro. Selecciona un departamento para filtrar el mapa.
            </p>
            {seleccion && <button className="map-button" onClick={() => setSeleccion(null)}>Quitar filtro · {seleccion}</button>}
            <div className="table-scroll">
              <table className="data-table">
                <thead><tr>
                  <th>Departamento</th><th>Población total</th><th>Sismos</th><th>Mag. máx.</th>
                </tr></thead>
                <tbody>{zonas.map((z) => (
                  <tr key={z.departamento}
                    onClick={() => setSeleccion(norm(z.departamento) === norm(seleccion || "") ? null : z.departamento)}
                    className={`click-row ${norm(z.departamento) === norm(seleccion || "") ? "selected-row" : ""}`}>
                    <td>{z.departamento}</td><td>{fmtNum(z.poblacion)}</td><td>{z.sismos}</td>
                    <td>{z.magnitudMax != null ? Number(z.magnitudMax).toFixed(1) : "-"}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
            <p className="update-note">Actualizado: {new Date(data.generado).toLocaleString("es-PE")}</p>
          </aside>
        </section>
      )}
    </main>
  );
}
