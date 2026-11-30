# Avisos de reportes por Telegram

El backend puede avisar al administrador cuando una Saga registra un reporte. Usa la Bot API oficial de Telegram por HTTPS, sin añadir dependencias ni un servicio de correo de pago.

## Crear el bot y obtener el chat ID

1. En Telegram, abre **@BotFather**, envía `/newbot` y sigue las instrucciones. Guarda el token que te entrega como secreto.
2. Abre el chat con tu nuevo bot y envíale `/start`.
3. En el navegador, consulta `https://api.telegram.org/bot<TU_TOKEN>/getUpdates` y copia `message.chat.id` del mensaje `/start` más reciente. Sustituye `<TU_TOKEN>` localmente; no compartas la URL ni el token.

## Configurar Render

En **Render → servicio Backend → Environment**, agrega:

| Variable | Valor |
| --- | --- |
| `TELEGRAM_BOT_TOKEN` | Token entregado por @BotFather |
| `TELEGRAM_CHAT_ID` | Chat ID obtenido en el paso anterior |

Guarda los cambios y espera a que Render termine el despliegue. No pongas estos valores en Vercel, en el frontend ni en Git.

## Comprobarlo

Inicia sesión en `/admin` y genera un reporte. Telegram recibirá el ID, la magnitud mínima, los sismos fuertes, la población expuesta y los departamentos afectados. Si un paso posterior obliga a compensar la Saga, se enviará un mensaje de corrección.

Si ambas variables están vacías, el reporte puede completarse y la bitácora indicará que Telegram está pendiente de configuración; el registro interno queda en PostgreSQL. Si solo se configura una variable o Telegram rechaza el envío, la Saga falla y ejecuta sus compensaciones.
