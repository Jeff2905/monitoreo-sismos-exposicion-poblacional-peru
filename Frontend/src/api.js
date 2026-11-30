const configurada = process.env.REACT_APP_API_URL?.trim().replace(/\/+$/, "");

// CRA inyecta REACT_APP_API_URL durante el build de Vercel. En desarrollo local
// se conserva el backend local; en producción no se intenta llamar a localhost.
export const API_URL = configurada || (process.env.NODE_ENV === "development" ? "http://localhost:4000" : null);
