# Servidor de FinAgent (beta)

La app **se abre y funciona**: no pide ni la clave de Gemini ni ningún código. En el primer arranque el teléfono crea solo su cuenta (gratis) en este servidor,
que pone la clave del negocio, aplica el **modelo fijo y los límites de cada plan** y registra el uso. La clave de Gemini vive solo en el servidor.

```
Teléfono (app)  ──►  Servidor de FinAgent (Cloudflare)  ──►  Gemini
  · datos de mercado (Yahoo, DolarAPI…)   · cuenta automática · plan y modelo fijo · límites · cuidado del cupo · clave
  · verificador de cifras
```
Los **datos de mercado se siguen pidiendo desde el teléfono** (Yahoo bloquea los servidores en la nube, lo medimos). El servidor solo hace de puente con la IA.

## Qué ve cada persona
- **Plan Gratis:** *Gemini 3.5 Flash-Lite · 3 conversaciones por día.* El chat y Ajustes lo dicen, y ofrecen los **planes de pago como "próximamente"** (Plus y Pro: modelo más potente y más conversaciones) con un botón **"Avisame"**. Todavía no se pueden contratar: el botón solo anota el interés (lo ves en el panel).
- Si le das un **código de plan** a un tester (panel → "Crear códigos"), lo canjea en *Ajustes → Tengo un código* y su cuenta pasa a Plus o Pro.
- Cuando no hay capacidad, la app **explica qué pasó** ("Hay mucha demanda… probá en 30 segundos", "Hoy se agotó la capacidad gratuita…") y aclara que **la conversación no se descontó**. No hay "reintentando…" en el modo servidor.

## Con la clave gratuita de Gemini (lo que vas a usar por ahora)
- **Es posible para una beta chica**, con tres consecuencias que ya están resueltas en el código:
  1. **Privacidad:** con el nivel gratuito, Google puede usar lo que escriban para mejorar sus productos. La app lo avisa sola (chat y Ajustes) mientras `GEMINI_TIER = "free"`. **Al pasar al nivel de pago, cambialo a `"paid"`** y el aviso desaparece.
  2. **Capacidad limitada:** el servidor se cuida a sí mismo para no chocar contra el límite de Google (`GEMINI_RPM` pedidos por minuto, `GLOBAL_DAILY_ANSWERS` conversaciones por día, entre todos). Los números de `wrangler.toml` son conservadores; el panel muestra cuántas veces faltó cupo para que los ajustes con datos reales.
  3. **Un solo modelo en el plan gratis:** no salta a otros modelos (los de pago sí tienen respaldo). Si Gemini no tiene cupo de Flash-Lite, se explica como falta de capacidad.
- **No sirve para un lanzamiento público** (cupos mínimos y los datos de los usuarios en manos de Google). Para eso hay que pasar al nivel de pago.

## Antes de invitar a nadie (checklist)
- [ ] **Beta chica, cerrada y gratis.** Los datos de mercado salen de Yahoo, que no permite uso comercial. Antes de cobrar o de publicar en Google Play hace falta una licencia de datos.
- [ ] Avisales a los testers que el nivel gratuito de Gemini usa sus consultas (la app ya lo dice).
- [ ] Dictamen de un abogado de mercado de capitales (la app es informativa: no recomienda comprar ni vender).
- [ ] La política de privacidad debe decir que las consultas se envían a un proveedor de IA externo (Google).

## Puesta en marcha (una sola vez, ~20 minutos)
**A. Cloudflare** (gratis, sin tarjeta)
1. Creá una cuenta en cloudflare.com.
2. En *Workers & Pages*, registrá tu **subdominio de workers.dev** (te lo pide la primera vez; el despliegue falla sin él).
3. Copiá tu **Account ID** (aparece en *Workers & Pages*, a la derecha).
4. *My Profile → API Tokens → Create Token*: plantilla **"Edit Cloudflare Workers"** y agregale el permiso **Account · D1 · Edit**. Copiá el token (se muestra una sola vez).

**B. Secretos en GitHub** (*Settings → Secrets and variables → Actions → New repository secret*)

| Nombre | Valor |
|---|---|
| `CLOUDFLARE_API_TOKEN` | el token del paso A.4 |
| `CLOUDFLARE_ACCOUNT_ID` | el Account ID del paso A.3 |
| `GEMINI_API_KEY` | tu clave de Gemini (la gratuita sirve por ahora) |
| `JWT_SECRET` | 40 o más caracteres al azar (usá el generador de tu administrador de contraseñas) |
| `ADMIN_TOKEN` | otros 40 o más caracteres al azar: es la contraseña de tu panel |

**C. Desplegar:** pestaña *Actions → "Servidor (Cloudflare)" → Run workflow*. Hace los tests, crea la base, la prepara, sube el servidor y carga los secretos.
Al terminar, en el registro aparece la dirección, algo como `https://finagent-api.TU-SUBDOMINIO.workers.dev`.

**D. Decirle a la app cuál es su servidor:** *Settings → Secrets and variables → Actions → Variables → New repository variable*: nombre `API_BASE`, valor la dirección de arriba (sin `/` al final).

**E. Compilar el APK:** *Actions → "Build APK" → Run workflow*. Si existe `API_BASE`, es el **APK de la beta** (se abre y funciona, sin clave ni código). Sin esa variable, es el APK de desarrollo (pide la clave de Gemini).

**F. (Opcional) Códigos de plan para testers:** abrí `https://TU-DIRECCIÓN/admin`, pegá tu `ADMIN_TOKEN`, elegí plan, cantidad y usos por código. Cada tester lo canjea en *Ajustes → Tengo un código*.
> Los códigos **no** se crean desde GitHub Actions a propósito: el repositorio es público y los registros también.

## Inicio de sesión con Google (preparado, falta el lado del teléfono)
El **servidor ya lo soporta y está probado** (verifica la firma del token de Google, conserva el plan y el uso de quien venía como invitado, y guarda solo un identificador de la cuenta: ni correo ni nombre). Para activarlo hacen falta dos cosas que dependen de tu cuenta:
1. En Google Cloud: crear el *OAuth client ID* de tipo Web y el de Android (con el SHA-1 de tu firma) y poner el ID web en `GOOGLE_CLIENT_ID` (`wrangler.toml`; acepta varios separados por coma).
2. En la app: instalar un plugin nativo de Google Sign-In y registrarlo con `registerGoogleProvider(...)`. No está incluido a propósito: sin un teléfono real y tu proyecto de Google no se puede probar, y un plugin sin probar podría romper la compilación. Mientras tanto el botón se muestra como "Próximamente".

## Cuentas con correo y contraseña (migración 0004)

Registro con correo, usuario, nombre y nacionalidad; inicio de sesión con correo o usuario; verificación del correo y recuperación de la contraseña con un código de 6 dígitos (vence en 15 minutos, 5 intentos). Las cuentas de invitado y de Google siguen funcionando igual; al registrarse, una cuenta de invitado se convierte (conserva plan y uso).

1. **Migración** (una vez): `npx wrangler d1 migrations apply finagent --remote` (aplica `0004_accounts.sql`).
2. **Secreto de contraseñas** (recomendado): `npx wrangler secret put PASSWORD_PEPPER` con una cadena larga al azar. Si no está, se usa `JWT_SECRET`. **No se cambia una vez que hay cuentas** (las contraseñas guardadas dejarían de servir).
3. **Correo gratis con Gmail** (recomendado para empezar; llega a cualquier dirección, hasta 500 por día):
   - Creá una cuenta de Gmail para la app (p. ej. `finagent.app@gmail.com`) y activá la verificación en dos pasos.
   - En myaccount.google.com/apppasswords generá una "contraseña de aplicación" (16 letras).
   - GitHub → Settings → Secrets and variables → Actions: variable `GMAIL_USER` (la dirección) y secreto `GMAIL_APP_PASSWORD`. El workflow los carga.
   - No cambies la contraseña de esa cuenta: Google revoca las contraseñas de aplicación al cambiarla.
   - Además, al registrarse cada persona recibe un **código de recuperación** (se muestra una sola vez) para entrar si olvida la contraseña aunque el correo no llegue.
4. **Correo con Resend** (alternativa, cuando haya dominio propio; si están los dos, se usa Gmail):
   - Creá la cuenta en resend.com y una API key con permiso "Sending access": `npx wrangler secret put RESEND_API_KEY`.
   - `MAIL_FROM` (variable, no secreta): por ejemplo `FinAgent <hola@tudominio.com>`.
   - **Sin un dominio propio verificado en Resend, solo se puede mandar a la dirección con la que creaste la cuenta de Resend** (remitente `onboarding@resend.dev`). Sirve para probar vos; para la beta hace falta un dominio (registros DNS SPF y DKIM que Resend te indica).
   - Plan gratis de Resend: 100 correos por día y 3.000 por mes.
5. Con Gmail o Resend configurado, `/health` informa `mail: true` y la app muestra los pasos de verificación y "¿Olvidaste tu contraseña?".

Contraseñas: PBKDF2-SHA256 con sal propia y la "pimienta" del servidor, 50.000 rondas por defecto (el plan gratis de Workers da 10 ms de procesador por pedido). Con Workers pago se puede subir con `PBKDF2_ITER`; las contraseñas viejas se actualizan solas al iniciar sesión. Cambiar o recuperar la contraseña cierra todas las demás sesiones. Límites: 30 registros y 30 inicios de sesión por IP y hora, bloqueo de la cuenta 1 hora tras 8 contraseñas incorrectas, 3 reenvíos de código por hora.

## Estadísticas de la beta (opt-in)
Guía completa, con los criterios para decidir: [`docs/BETA.md`](../docs/BETA.md).
- **Rutas:** `POST /v1/consent`, `POST /v1/events` (lotes de hasta 40, 90 por hora y usuario), `POST /v1/feedback`, `POST /v1/interest` con `{feature}` (votos), y para el administrador `GET /v1/admin/metrics?days=14` y `GET /v1/admin/events.csv`. Se ven en `/admin`, tarjeta *Beta*.
- **Migración `0002_analytics.sql`** (tablas `consent`, `events`, `feedback`): el workflow del servidor la aplica sola.
- **Privacidad:** el servidor descarta los eventos de quien no dio su consentimiento y solo acepta valores de listas cerradas (`src/telemetry.ts`): no puede guardar texto libre. El comentario que la persona decide enviar sí es texto.
- **No probado en Cloudflare real:** el cálculo del tablero carga los eventos del período en memoria; con una beta chica entra en el límite de CPU del plan gratuito (10 ms), pero si diera "CPU exceeded", usá el CSV o un período más corto.

## Operación
- **Panel (`/admin`):** respuestas, tokens y dólares por día y por modelo; cuentas; **cuántas veces faltó cupo** (de Gemini y del servidor); **cuánta gente quiere Plus y Pro** (el dato para decidir precios); bloquear o cambiar de plan.
- **Antiabuso sin pedir registro:** 5 cuentas nuevas por dirección y día, `MAX_NEW_USERS_PER_DAY` en total, freno por ráfagas y tope de gasto (`DAILY_BUDGET_USD`, importa con el nivel de pago). Una cuenta es un teléfono: reinstalar la app crea otra (otro cupo gratis); por eso los topes. **Para abrir al público hace falta inicio de sesión con Google** (1 cuenta de Google = 1 cupo) y verificar que la app es la original (Play Integrity).
- **Planes** (`src/plans.ts`, una sola fuente para la app y el servidor): Gratis 3 por día / 90 por mes con Gemini 3.5 Flash-Lite · Plus 10 y 200 con Gemini 3.8 Flash · Pro 30 y 600 con Gemini 3.8 Flash y análisis profundo con Gemini 3.1 Pro. **Plus y Pro son una propuesta preliminar** (sin precio, no contratables): ajustalos con el costo real y el interés medido.
- **Calculadora de precios** (panel → "Calculadora de precios"): cuánto cuesta atender a una persona de cada plan (uso moderado y peor caso) y qué precio conviene cobrar, con tu comisión, impuestos y margen. Usa el **costo real medido** de cada modelo cuando hay al menos 5 respuestas; si no, lo estima con el precio oficial de Gemini. Ojo: el 3.8 Flash duplica su precio el 1-ene-2027.
- **Emergencia:** poné `KILL_SWITCH = "1"` en `[vars]` y volvé a desplegar: el servidor responde "en mantenimiento".

## Qué se probó y qué no
Probado: 285 tests, la app completa contra el servidor, 40 verificaciones en un Chromium real y el servidor corriendo en el motor de Cloudflare (workerd) con D1 local.
**No probado** (no hay acceso a tu cuenta de Cloudflare): el despliegue real y los permisos exactos del token. Si el workflow falla, el mensaje dice en qué paso: lo más probable es un permiso del token (agregá el que pida) o el subdominio de workers.dev.
- El plan gratuito de Cloudflare tiene 10 ms de CPU por pedido. Debería alcanzar, pero es el primer lugar donde mirar si hay errores "CPU exceeded".
- La base D1 gratuita corta las consultas si se pasa de su cupo diario. Para una beta sobra.

## Desarrollo local
`npm run server:dev` levanta el servidor en `http://localhost:8787` con un Gemini **falso** (no gasta cupo; token de administrador `dev-admin`).
Con `GEMINI_API_KEY=… npm run server:dev` usa Gemini real. `npm run test:e2e-server` corre la app en un navegador real contra un servidor simulado.

## Avisos push (opcional): dólar, miedo y codicia y resumen diario
La app ya trae notificaciones **locales** (análisis listo, alertas de precio, termómetro de tensión) que no necesitan nada de esto.
Para los avisos que manda el **servidor** (dólar, miedo y codicia cripto, resumen diario) hace falta Firebase:
1. En [console.firebase.google.com](https://console.firebase.google.com) → *Agregar proyecto* → elegí **el mismo proyecto de Google Cloud** que usás para el inicio de sesión con Google.
2. *Agregar app → Android*, paquete `com.finagent.app` (el SHA-1 es opcional acá). Descargá `google-services.json`.
3. GitHub → *Settings → Secrets and variables → Actions → New repository secret*: `GOOGLE_SERVICES_JSON` = el contenido completo de ese archivo. Con él, el workflow del APK instala el plugin de Firebase y la app se suscribe a los tópicos.
4. Firebase → ⚙ *Configuración del proyecto → Cuentas de servicio → Generar nueva clave privada*. Secreto `FCM_SERVICE_ACCOUNT` = el contenido del JSON descargado. (Verificá en Google Cloud que esté habilitada la *Firebase Cloud Messaging API*.)
5. Volvé a desplegar el servidor (*Actions → Servidor (Cloudflare)*): aplica la migración `0003_push.sql` y carga el secreto. El Cron Trigger (`wrangler.toml → [triggers]`) corre cada 15 minutos; sin el secreto no hace nada.

Cómo funciona sin datos personales: la app se suscribe a tópicos públicos por categoría, idioma y **hora UTC** (`macro_dolar_es_h13`), solo a las horas fuera del horario de silencio de la persona. El servidor manda cada aviso al tópico de la hora en curso y nunca sabe quién está suscripto. Antes de enviar, cada texto pasa por los mismos controles de cumplimiento que la app (`assertSafe` en `server/push.ts`): si un aviso prometiera "tiempo real" o sonara a recomendación, no sale.
