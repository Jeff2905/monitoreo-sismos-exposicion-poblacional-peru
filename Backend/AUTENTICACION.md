# Prueba gratuita y cuentas

El cupo de prueba se identifica por correo electrónico verificado y se guarda en Neon, no en la IP ni en el almacenamiento del navegador. Por eso refrescar la página, abrir otra pestaña o usar otro dispositivo no reinicia los dos reportes. Cada código vence a los 10 minutos, permite cinco intentos y se pueden solicitar hasta tres códigos cada 15 minutos por correo.

La verificación usa Resend por HTTPS. Render bloquea SMTP saliente en sus servicios gratuitos; una API de correo por HTTPS funciona por el puerto 443. [Restricciones de correo de Render](https://render.com/articles/can-i-send-email-over-smtp-from-render), [API de correo de Resend](https://resend.com/features/email-api).

## Configurar Render

Conserva `DATABASE_URL` y agrega estas variables en **Render → servicio Backend → Environment**:

| Variable | Valor |
| --- | --- |
| `JWT_SECRET` | Secreto aleatorio generado con el comando de abajo |
| `RESEND_API_KEY` | Clave API privada de Resend |
| `EMAIL_FROM` | Remitente en un dominio verificado en Resend, por ejemplo `Monitoreo <reportes@tu-dominio.com>` |

Genera `JWT_SECRET` localmente:

```powershell
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
```

No publiques esos valores ni los guardes en el repositorio. Los códigos de verificación se guardan como hashes y las contraseñas de cuenta usan bcrypt.

## Flujo de usuario

1. La persona introduce su correo y confirma el código recibido.
2. Puede generar dos reportes exitosos. Los intentos que terminan compensados no descuentan el cupo.
3. Al agotarlo, el mapa sigue visible y el panel pide crear una contraseña para ese correo verificado.
4. Tras registrarse, inicia sesión con correo y contraseña para generar reportes y consultar tablas e historial.

El mismo correo conserva el cupo entre navegadores y redes; usuarios que comparten NAT no comparten cuota. La verificación del correo prueba control del buzón, no identidad legal ni impide crear otra cuenta de correo.

Las tablas nuevas (`codigos_email` y `saga_pruebas`) se crean al iniciar el backend mediante el esquema idempotente.
