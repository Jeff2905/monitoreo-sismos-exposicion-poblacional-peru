# Alertas automáticas de sismos nuevos por Telegram

El monitor consulta los sismos recientes publicados por el IGP cada cinco minutos mediante GitHub Actions. Guarda las claves de sismos ya vistos en Neon para no repetir avisos, y envía los nuevos a Telegram. No depende de que alguien tenga abierta la web. La Bot API oficial de Telegram es gratuita.

## 1. Configurar Render

Despliega primero el backend con este monitor. En **Render → servicio Backend → Environment**, agrega:

| Variable | Valor |
| --- | --- |
| `TELEGRAM_BOT_TOKEN` | Token privado de @BotFather |
| `TELEGRAM_CHAT_ID` | Chat ID donde el bot enviará alertas |
| `SISMO_MONITOR_SECRET` | Secreto aleatorio de al menos 32 caracteres |

Genera el secreto del monitor localmente con:

```powershell
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
```

Usa ese mismo valor para `SISMO_MONITOR_SECRET` en Render y GitHub. Guarda los cambios y despliega el servicio.

## 2. Configurar GitHub Actions

En el repositorio, abre **Settings → Secrets and variables → Actions**.

En **Variables**, crea:

| Nombre | Valor |
| --- | --- |
| `RENDER_BACKEND_URL` | URL pública del backend en Render, por ejemplo `https://tu-backend.onrender.com`, sin `/` al final |

En **Secrets**, crea:

| Nombre | Valor |
| --- | --- |
| `SISMO_MONITOR_SECRET` | El mismo secreto configurado en Render |

El token de Telegram y la URL de Neon permanecen solo en Render; GitHub Actions no recibe esas credenciales.

## 3. Activar y comprobar

Sube el archivo `.github/workflows/alertas-sismos.yml` al branch predeterminado. En GitHub, abre **Actions → Revisar sismos recientes → Run workflow** para iniciar el monitor. La primera ejecución guarda los sismos actuales como línea base y no manda mensajes antiguos. Cuando el IGP publique registros nuevos, el bot enviará la alerta.

Las ejecuciones programadas se repiten cada cinco minutos. En repositorios públicos, GitHub Actions usa gratuitamente sus runners estándar. Render Free puede dormirse tras 15 minutos sin recibir solicitudes; este monitor lo consulta cada cinco minutos y puede mantenerlo activo, consumiendo cerca de 720 de las 750 horas gratuitas mensuales del workspace si corre de manera continua. Si el workspace comparte esas horas con otros servicios, vigila el uso en Render.

GitHub puede retrasar las tareas programadas en momentos de alta carga y desactiva schedules de repositorios públicos tras 60 días sin actividad. El IGP también puede publicar los datos con demora. Por eso son avisos informativos del monitor, no un sistema oficial de alerta temprana.
