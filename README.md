# Monitoreo de sismos y población departamental del Perú

Aplicación web que reúne los sismos recientes reportados por el Instituto Geofísico del Perú (IGP) y los datos de población total por departamento. Incluye un panel administrativo que genera reportes mediante una saga persistida en PostgreSQL y permite enviar avisos de nuevos sismos a Telegram.

**Alcance de la métrica:** el reporte suma la población total de los departamentos donde se registraron sismos que superan la magnitud mínima elegida. No calcula cuántas personas viven o se encontraban cerca de los epicentros, ni mide daños o exposición local.

## Componentes

- **Frontend:** React 18, React Leaflet y Leaflet. Muestra el mapa, el resumen por departamento y el panel privado `/admin`.
- **Backend:** Node.js con Express. Expone la API, consulta las fuentes externas, integra sismos y población por departamento y gestiona autenticación, reportes y alertas.
- **Base de datos:** PostgreSQL. Guarda reportes, ejecuciones Saga, bitácoras y sismos procesados por el monitor.
- **Datos de población:** consulta opcional al datastore del INEI; si no se configura, usa `Backend/data/poblacion_departamental.json`.

## Requisitos

- Node.js 22 o posterior (las pruebas usan `node:sqlite`).
- npm.
- PostgreSQL para usar el panel de reportes y las alertas automáticas.

## Desarrollo local

En una terminal, inicia el backend:

```bash
cd Backend
npm install
npm run dev
```

En otra terminal, inicia el frontend:

```bash
cd Frontend
npm install
npm start
```

El frontend se sirve en `http://localhost:3000` y el backend en `http://localhost:4000`. Para ejecutar la interfaz publicada contra una API remota, define `REACT_APP_API_URL` antes de construir el frontend. En desarrollo local usa `http://localhost:4000` como valor predeterminado.

## Variables de entorno del backend

Configúralas en el entorno de ejecución (por ejemplo, un archivo `Backend/.env` local o la configuración del servicio de despliegue). No subas secretos ni archivos `.env` al repositorio.

| Variable | Uso |
| --- | --- |
| `PORT` | Puerto HTTP; predeterminado `4000`. |
| `SHUTDOWN_TIMEOUT_MS` | Tiempo máximo para cerrar solicitudes activas antes de forzar el cierre; predeterminado `20000` ms. |
| `CORS_ORIGINS` | Orígenes permitidos separados por comas. Predeterminados: `http://localhost:3000` y el frontend publicado configurado en el código. |
| `IGP_SISMOS_URL` | URL de consulta ArcGIS REST del servicio de sismos del IGP. |
| `HTTP_TIMEOUT_MS` | Tiempo límite para las consultas externas; predeterminado `8000` ms. |
| `CACHE_TTL_SECONDS` | Duración de la caché de sismos y población; predeterminado `300` segundos. |
| `INEI_RESOURCE_ID` | Identificador del recurso DKAN del INEI. Si se define, también se requieren la URL y los nombres de campos siguientes. |
| `INEI_DATASTORE_URL` | URL de la API datastore del INEI. |
| `INEI_FIELD_DEPARTAMENTO` | Campo de departamento en los registros del INEI. |
| `INEI_FIELD_POBLACION` | Campo numérico de población en los registros del INEI. |
| `INEI_SNAPSHOT_PATH` | Ruta opcional al JSON local de población; predeterminada `data/poblacion_departamental.json` desde `Backend/`. |
| `DATABASE_URL` | Cadena de conexión PostgreSQL. Necesaria para reportes Saga y el monitor de alertas. |
| `SAGA_USERNAME` | Usuario administrador del panel. |
| `SAGA_PASSWORD_HASH` | Hash bcrypt de la contraseña del administrador. |
| `JWT_SECRET` | Secreto para firmar sesiones; debe tener al menos 32 caracteres. |
| `TELEGRAM_BOT_TOKEN` | Token del bot usado para alertas automáticas. |
| `TELEGRAM_CHAT_ID` | Chat de destino para las alertas de Telegram. |
| `SISMO_MONITOR_SECRET` | Secreto de al menos 32 caracteres que autoriza la ruta del monitor automático. |
| `MAX_REPORTES` | Máximo de reportes almacenados; predeterminado `200`. |

Genera un hash de contraseña de administrador de forma interactiva:

```bash
cd Backend
npm run hash-password
```

Genera `JWT_SECRET` y `SISMO_MONITOR_SECRET` con un generador criptográfico seguro. Conserva ambos valores como secretos del entorno.

## API

| Método | Ruta | Acceso | Descripción |
| --- | --- | --- | --- |
| `GET` | `/` | Público | Estado básico del backend y rutas principales. |
| `GET` | `/api/sismos?limit=100` | Público | Sismos recientes del IGP; el límite máximo es 500. |
| `GET` | `/api/poblacion` | Público | Población departamental del INEI o del snapshot local. |
| `GET` | `/api/sismos-poblacion` | Público | Sismos recientes y población total por departamento. |
| `GET` | `/api/exposicion` | Público | Alias heredado de `/api/sismos-poblacion`; no representa exposición al epicentro. |
| `GET` | `/api/salud` | Público | Estado de PostgreSQL, autenticación y configuración de Telegram; nunca devuelve secretos. |
| `POST` | `/api/auth/login` | Público | Inicia sesión con `usuario` y `contrasena`; devuelve un JWT. |
| `GET` | `/api/auth/me` | JWT | Valida la sesión actual. |
| `GET` | `/api/reportes` | JWT | Lista reportes guardados. |
| `POST` | `/api/reportes` | JWT | Genera un reporte; acepta `magnitudMinima` como parámetro opcional. Devuelve `poblacionTotalDepartamentosConSismosFuertes` y `departamentosConSismosFuertes`. |
| `GET` | `/api/sagas` | JWT | Lista ejecuciones Saga. |
| `GET` | `/api/sagas/:id` | JWT | Devuelve la ejecución y su bitácora. |
| `POST` | `/api/alertas/sismos/revisar` | Secreto Bearer | Detecta sismos nuevos y los notifica por Telegram. |

Las rutas protegidas requieren `Authorization: Bearer <token>`. Las credenciales de acceso se configuran mediante `SAGA_USERNAME`, `SAGA_PASSWORD_HASH` y `JWT_SECRET`; el token vence a las ocho horas.

## Monitor de alertas

El workflow [`.github/workflows/alertas-sismos.yml`](.github/workflows/alertas-sismos.yml) consulta el backend cada diez minutos. Para activarlo, configura en el entorno del backend `DATABASE_URL`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` y `SISMO_MONITOR_SECRET`. En GitHub Actions configura la variable `RENDER_BACKEND_URL` con la URL pública del backend y el secreto `SISMO_MONITOR_SECRET` con el mismo valor que en el backend. También puedes iniciar el workflow manualmente desde la pestaña **Actions**.

La primera ejecución guarda una línea base y no envía alertas por sismos antiguos. Los datos dependen de la publicación del IGP; estas notificaciones son informativas y no constituyen un sistema oficial de alerta temprana.

Más detalles: [`Backend/AUTENTICACION.md`](Backend/AUTENTICACION.md) y [`Backend/NOTIFICACIONES_TELEGRAM.md`](Backend/NOTIFICACIONES_TELEGRAM.md).

## Despliegue

### Backend en Render

El archivo [`render.yaml`](render.yaml) define el servicio Node.js con `Backend/` como directorio raíz, `npm ci` como comando de compilación y `npm start` como inicio. En Render, crea un Blueprint desde el repositorio y proporciona los valores solicitados para `DATABASE_URL`, `SAGA_USERNAME` y `SAGA_PASSWORD_HASH`. El Blueprint genera `JWT_SECRET` y `SISMO_MONITOR_SECRET`; configura este último también como secreto en GitHub Actions. Si activas las alertas, agrega además `TELEGRAM_BOT_TOKEN` y `TELEGRAM_CHAT_ID` al entorno de Render.

El endpoint de comprobación es `/api/salud`. La URL de Render debe establecerse en Vercel como `REACT_APP_API_URL`, sin una barra final. Si el dominio de Vercel cambia o usas dominios de preview, actualiza `CORS_ORIGINS` en Render con los orígenes permitidos, separados por comas. Al editar un Blueprint existente, Render no vuelve a solicitar valores `sync: false`; administra esos secretos desde el panel de Environment.

### Frontend en Vercel

Al importar el repositorio como proyecto Vercel, establece **Root Directory** en `Frontend`. Usa Create React App, `npm run build` y `build` como directorio de salida. Define `REACT_APP_API_URL` en los entornos Production y Preview antes de cada build. El archivo [`Frontend/vercel.json`](Frontend/vercel.json) reescribe `/admin` y `/admin/` a la aplicación React.

## Operación en producción

El backend valida las variables al iniciar: una URL del IGP válida y el snapshot INEI (o una configuración completa del datastore) son necesarios. Las variables de autenticación deben configurarse juntas; los secretos JWT y del monitor requieren al menos 32 caracteres. PostgreSQL y Telegram son dependencias opcionales, pero el log de inicio advierte si están ausentes o incompletas. Los logs son JSON y redactan URLs para evitar registrar credenciales.

`GET /api/salud` muestra el estado de cada dependencia sin publicar valores secretos. Si PostgreSQL está configurada pero no responde, devuelve `503`; si no está configurada, indica estado degradado sin desactivar las rutas públicas IGP/INEI. Ante `SIGTERM` o `SIGINT`, el servidor deja de aceptar solicitudes, espera las activas y cierra el pool de PostgreSQL dentro de `SHUTDOWN_TIMEOUT_MS`.

Las conexiones remotas a PostgreSQL verifican el certificado TLS con las autoridades de confianza del runtime. La aplicación elimina `sslmode` del URI para aplicar esa política; no admite certificados de cliente indicados como parámetros del URI.

## Pruebas y compilación

Pruebas del backend:

```bash
cd Backend
npm test
```

Compilación de producción del frontend:

```bash
cd Frontend
npm run build
```

## Estructura

```text
Backend/
  data/                 Snapshot de población
  scripts/              Herramientas de configuración
  src/
    db/                 Esquema y repositorio PostgreSQL
    rutas/              Rutas HTTP
    saga/               Orquestación, compensaciones y recuperación
    services/           Integración IGP, INEI y Telegram
  test/                 Pruebas de la saga
Frontend/
  public/               Documento HTML de entrada
  src/                  Aplicación React y estilos
.github/workflows/      Ejecución programada del monitor de sismos
```
