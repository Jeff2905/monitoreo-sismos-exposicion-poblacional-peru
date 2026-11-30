# Configurar acceso para generar reportes

La consulta del mapa, el estado de la base de datos y el historial son públicos. Para ejecutar `POST /api/reportes` se necesita iniciar sesión. El backend devuelve un token firmado que vence a las 8 horas.

## Crear el hash de la contraseña

Desde una terminal local, ejecuta:

```powershell
cd Backend
npm install
npm run hash-password
```

Escribe una contraseña de al menos 12 caracteres cuando la terminal lo solicite. No se mostrará mientras la escribes. Copia el hash que se imprime.

Genera un secreto JWT nuevo:

```powershell
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
```

## Configurar Render

En **Render → servicio Backend → Environment**, conserva `DATABASE_URL` y agrega:

| Variable | Valor |
| --- | --- |
| `SAGA_USERNAME` | El nombre de usuario que usarás para iniciar sesión |
| `SAGA_PASSWORD_HASH` | El hash generado en el primer paso |
| `JWT_SECRET` | El secreto aleatorio generado arriba |

Guarda los cambios y espera el nuevo despliegue. No guardes la contraseña original ni el secreto JWT en el repositorio.

En Vercel no se configura ninguna contraseña. Al abrir la aplicación, inicia sesión en el panel de reportes para habilitar el botón **Generar reporte**. El token permanece en la sesión del navegador y vence a las 8 horas.

## Comprobación

Sin token, un `POST /api/reportes` debe responder `401`. Con el usuario y contraseña configurados, el panel permite generar reportes. Las lecturas del mapa y del historial permanecen públicas.
