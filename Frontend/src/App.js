import React, { useEffect, useMemo, useState } from "react";
import { MapContainer, TileLayer, CircleMarker, Popup } from "react-leaflet";
import axios from "axios";
import PanelSagaDB from "./components/PanelSagaDB.js";
import { API_URL } from "./api.js";

const norm = (s) =>
  (s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toUpperCase();
const fmtFecha = (f) => (typeof f === "number" ? new Date(f).toLocaleDateString("es-PE") : f ?? "N/D");
const fmtNum = (n) => (n == null ? "Sin dato" : Number(n).toLocaleString("es-PE"));

export default function App() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [seleccion, setSeleccion] = useState(null);

  useEffect(() => {
    if (!API_URL) {
      setError("Falta configurar REACT_APP_API_URL en Vercel con la URL pública del backend de Render.");
      return;
    }
    axios
      .get(`${API_URL}/api/exposicion`)
      .then((res) => setData(res.data))
      .catch((err) => setError(err.response?.data?.detalle || "No se pudo conectar con el backend. Revisa la URL y CORS."));
  }, []);

  const zonas = useMemo(
    () => [...(data?.zonas || [])].sort((a, b) => b.sismos - a.sismos || (b.poblacion || 0) - (a.poblacion || 0)),
    [data]
  );
  const sismosVisibles = useMemo(() => {
    const todos = data?.sismos || [];
    return seleccion ? todos.filter((s) => norm(s.departamento) === norm(seleccion)) : todos;
  }, [data, seleccion]);

  return (
    <main style={{ fontFamily: "sans-serif", color: "#172033" }}>
      <header style={{ padding: "16px 20px 4px", textAlign: "center" }}>
        <h1 style={{ fontSize: 24, margin: "4px 0 12px" }}>Monitoreo de sismos y exposición poblacional · Perú</h1>
      </header>

      {data?.desactualizado && (
        <p role="status" style={{ background: "#fff3cd", padding: 10, textAlign: "center", margin: 0 }}>
          Se muestran los últimos datos disponibles; las fuentes externas no respondieron.
        </p>
      )}



      {error ? (
        <section role="alert" style={{ margin: 20, padding: 16, background: "#fff4f2", border: "1px solid #e5a39b", borderRadius: 8 }}>
          <strong>No se pudo cargar el mapa de exposición.</strong>
          <p style={{ marginBottom: 0 }}>{error}</p>
        </section>
      ) : !data ? (
        <p role="status" style={{ padding: 20 }}>Cargando datos del IGP e INEI…</p>
      ) : (
        <section style={{ display: "flex", minHeight: "70vh", flexWrap: "wrap", borderTop: "1px solid #e5e7eb" }}>
          <div style={{ flex: "1 1 520px", minHeight: 420 }}>
            <MapContainer center={[-9.19, -75.0]} zoom={5} style={{ height: "100%", minHeight: 420, width: "100%" }}>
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

          <aside style={{ flex: "0 1 390px", maxHeight: "70vh", minWidth: 300, overflow: "auto", borderLeft: "1px solid #e5e7eb", padding: 16, boxSizing: "border-box" }}>
            <h2 style={{ fontSize: 19, marginTop: 0 }}>Exposición por departamento</h2>
            <p style={{ fontSize: 13, color: "#555" }}>
              {data.sismos.length} sismos recientes del IGP. Selecciona un departamento para filtrar el mapa.
            </p>
            {seleccion && <button onClick={() => setSeleccion(null)} style={{ marginBottom: 8 }}>Ver todos</button>}
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", fontSize: 13, borderCollapse: "collapse" }}>
                <thead><tr style={{ textAlign: "left", borderBottom: "2px solid #333" }}>
                  <th>Departamento</th><th>Población</th><th>Sismos</th><th>Mag. máx.</th>
                </tr></thead>
                <tbody>{zonas.map((z) => (
                  <tr key={z.departamento}
                    onClick={() => setSeleccion(norm(z.departamento) === norm(seleccion || "") ? null : z.departamento)}
                    style={{ cursor: "pointer", borderBottom: "1px solid #eee", background: norm(z.departamento) === norm(seleccion || "") ? "#dbe9ff" : "transparent" }}>
                    <td>{z.departamento}</td><td>{fmtNum(z.poblacion)}</td><td>{z.sismos}</td>
                    <td>{z.magnitudMax != null ? Number(z.magnitudMax).toFixed(1) : "-"}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
            <p style={{ fontSize: 11, color: "#777" }}>Actualizado: {new Date(data.generado).toLocaleString("es-PE")}</p>
          </aside>
        </section>
      )}
      {/* La saga y PostgreSQL siguen disponibles aunque falle la carga del mapa. */}
      <PanelSagaDB />
    </main>
  );
}
