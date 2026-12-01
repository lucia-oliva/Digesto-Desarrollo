# SEC-08 / SEC-12 — Configuración y seguridad del formulario de contacto

## Alcance

Esta guía documenta la configuración y las medidas de seguridad incorporadas al formulario público de contacto de Digesto: transporte SMTP, destinatarios autorizados, validación de datos, Cloudflare Turnstile y rate limiting.

La matriz de acceso definida en AUD-00 establece que `POST /api/contacto` es un endpoint público, por lo que no requiere autenticación.

La solución implementada reemplaza el destinatario enviado por el navegador por un identificador de dependencia (`dependenciaId`). El backend determina el buzón autorizado mediante configuración privada.

Se incorporaron las siguientes medidas:

- Validación de los campos recibidos.
- Rechazo de destinatarios y cabeceras SMTP arbitrarias.
- Verificación de Cloudflare Turnstile en el backend.
- Limitación de solicitudes por dirección IP.
- Separación entre remitente institucional y dirección de respuesta del visitante.
- Envío de mensajes en texto plano.
- Manejo controlado de errores SMTP.
- Pruebas automatizadas de seguridad.
- Transporte SMTP local para pruebas de desarrollo.

## Contrato de entrada

El endpoint `POST /api/contacto` acepta exclusivamente los siguientes campos:

| Campo | Tipo | Restricción |
|---|---|---|
| dependenciaId | String | Identificador de una dependencia autorizada, entre 1 y 3 dígitos. |
| nombre | String | Entre 3 y 100 caracteres. |
| email | String | Dirección válida, máximo 254 caracteres. |
| mensaje | String | Entre 1 y 5000 caracteres. |
| captchaToken | String | Obligatorio, máximo 2048 caracteres. |

No se permite que el cliente establezca directamente el destinatario, remitente, cabeceras SMTP ni archivos adjuntos.

El destinatario se resuelve exclusivamente en el servidor mediante una lista de dependencias autorizadas.

## Archivos de configuración

Las plantillas de configuración disponibles son:

- `.env.example`: copiar a `.env` en la raíz cuando se utiliza Docker Compose.
- `Backend/.env.example`: copiar a `Backend/.env` cuando el backend se ejecuta directamente fuera de Docker.

Las variables privadas no deben incorporarse al repositorio.

## Variables privadas del backend

Estas variables se documentan tanto en `.env.example` como en `Backend/.env.example`:

```env
# Transporte SMTP institucional predeterminado: Gmail.
MAIL_USER=
MAIL_PASS=

# SMTP local de prueba (solo desarrollo).
# Desactivado por defecto.
MAIL_TEST_LOCAL=false
MAIL_TEST_HOST=127.0.0.1

# Un único buzón institucional autorizado por dependencia.
CONTACT_RECIPIENT_APLICADAS=
CONTACT_RECIPIENT_EXACTAS=
CONTACT_RECIPIENT_SALUD=
CONTACT_RECIPIENT_SOCIALES=
CONTACT_RECIPIENT_HUMANAS=
CONTACT_RECIPIENT_CONSEJO_SUPERIOR=
CONTACT_RECIPIENT_CHEPES=
CONTACT_RECIPIENT_CATUNA=
CONTACT_RECIPIENT_AIMOGASTA=
CONTACT_RECIPIENT_CHAMICAL=
CONTACT_RECIPIENT_VILLA_UNION=

# Verificación privada de Cloudflare Turnstile.
TURNSTILE_SECRET_KEY=
TURNSTILE_EXPECTED_HOSTNAME=
TURNSTILE_TIMEOUT_MS=5000

# Rate limiting del endpoint público de contacto.
CONTACT_RATE_LIMIT_WINDOW_MS=900000
CONTACT_RATE_LIMIT_MAX=5
```

## Variables públicas del frontend

La plantilla raíz `.env.example` incluye las variables públicas que Docker Compose entrega a Vite:

```env
VITE_API_BASE_URL=http://localhost:3000/api

# Clave pública del widget de Cloudflare Turnstile.
VITE_TURNSTILE_SITE_KEY=
```

## Transporte SMTP

El funcionamiento habitual del formulario utiliza Gmail como transporte SMTP institucional.

El remitente se obtiene de `MAIL_USER`, mientras que el destinatario se determina mediante la configuración autorizada de cada dependencia.

El correo electrónico del visitante se utiliza exclusivamente como `Reply-To`.

### Transporte SMTP de prueba

Para realizar pruebas manuales sin utilizar la cuenta institucional se incorporó un transporte SMTP local compatible con Mailpit.

El modo de prueba se habilita mediante:

```env
MAIL_TEST_LOCAL=true
MAIL_TEST_HOST=digesto-mailpit
```

Este transporte utiliza el puerto 1025 y no requiere autenticación SMTP.

Solo puede habilitarse cuando `NODE_ENV=development`. Si se intenta utilizar fuera de dicho entorno, la aplicación rechaza la configuración al iniciar.

El modo de prueba conserva las validaciones, la resolución de destinatarios autorizados y los controles de seguridad del formulario.

## Rate limiting

El endpoint público de contacto permite, por defecto, cinco solicitudes por dirección IP dentro de una ventana de quince minutos.

| Parámetro | Valor |
|---|---|
| Máximo de solicitudes | 5 |
| Ventana temporal | 900000 ms |
| Identificador | Dirección IP |
| Respuesta al superar el límite | HTTP 429 |

Las solicitudes que exceden el límite no invocan el transporte SMTP.

El almacenamiento de los contadores se realiza en memoria, por lo que corresponde al escenario de una única instancia del backend.

Si posteriormente se implementan múltiples instancias, deberá evaluarse un almacenamiento compartido para mantener los límites de manera consistente.

## Ejecución

### Backend fuera de Docker

Si todavía no existe el archivo de configuración:

```bash
cp Backend/.env.example Backend/.env
```

Completar las variables necesarias y ejecutar:

```bash
cd Backend
npm run dev
```

El backend carga `Backend/.env`.

### Frontend fuera de Docker

PowerShell:

```powershell
cd Digesto
$env:VITE_API_BASE_URL="http://localhost:3000/api"
$env:VITE_TURNSTILE_SITE_KEY="completar-site-key-publica"
npm run dev
```

Bash:

```bash
cd Digesto
VITE_API_BASE_URL=http://localhost:3000/api \
VITE_TURNSTILE_SITE_KEY=completar-site-key-publica \
npm run dev
```

### Docker Compose

Desde la raíz del repositorio, si todavía no existe el archivo `.env`:

```bash
cp .env.example .env
```

Completar las variables necesarias y ejecutar:

```bash
docker compose up -d --build
```

No sobrescribir archivos `.env` existentes que contengan configuraciones válidas.

## Verificaciones de la implementación original

Durante la implementación integrada mediante el PR #18 se documentaron los siguientes resultados:

- Turnstile genera y valida el token.
- El envío SMTP real fue aprobado y el correo llegó al buzón autorizado.
- `Reply-To` apunta al correo del visitante.
- La manipulación de campos SMTP y una dependencia inexistente son rechazadas.
- El rate limiting responde HTTP 429 al superar el máximo configurado.
- Las 18 suites y las 364 pruebas del backend fueron aprobadas.
- ESLint y el build del frontend fueron aprobados.

Evidencias:

- [Pull request #18](https://github.com/lucia-oliva/Digesto-Desarrollo/pull/18)
- [Ejecución de GitHub Actions](https://github.com/lucia-oliva/Digesto-Desarrollo/actions/runs/44601143515)

## Estado de dependencias

Durante el desarrollo de la implementación original también se actualizaron dependencias del frontend y del backend.

En la verificación documentada en el PR #18:

- `npm audit --omit=dev`: 0 vulnerabilidades reportadas.
- `npm audit`: 18 alertas moderadas asociadas a dependencias de desarrollo de Jest.
- `npm test`: 18 suites y 364 pruebas aprobadas.

Las alertas moderadas de desarrollo permanecen documentadas como pendientes de revisión.

No se utilizó `npm audit fix --force` para evitar cambios incompatibles.

Estos resultados corresponden a la implementación original y no sustituyen las verificaciones de regresión de modificaciones posteriores.

## Tratamiento de datos y dependencia externa

El formulario público de contacto de Digesto utiliza Cloudflare Turnstile como mecanismo de protección contra bots, spam y envíos automatizados.

### Datos procesados

Cloudflare Turnstile puede procesar señales técnicas como:

- Dirección IP del visitante.
- Huella digital TLS de la conexión.
- User-Agent del navegador.
- Clave pública del sitio y origen asociado.
- Señales técnicas del entorno del navegador.

El backend de Digesto realiza la validación mediante la API Siteverify, enviando el token generado por Turnstile, la clave privada del servicio y la dirección IP obtenida de la solicitud, cuando está disponible.

El nombre, correo electrónico y contenido del mensaje del formulario no se incluyen en la solicitud de validación enviada por el backend a Cloudflare.

### Finalidad del tratamiento

La integración tiene como finalidad prevenir el abuso del formulario público de contacto y proteger el servicio de correo institucional.

Según la política del proveedor, Cloudflare actúa como encargado del tratamiento para prestar el servicio de protección y como responsable del tratamiento cuando utiliza estas señales para mejorar sus mecanismos de detección de bots.

### Medidas de seguridad

- La clave privada permanece exclusivamente en el backend.
- La clave pública se configura en el frontend mediante una variable de entorno.
- La validación del token se realiza obligatoriamente en el servidor.
- Se verifica la acción asociada al formulario.
- Se verifica el hostname cuando está configurado.
- Ante una validación fallida o indisponibilidad del proveedor, no se realiza el envío SMTP.
- El flujo de contacto no registra deliberadamente tokens de verificación ni credenciales del servicio.

Antes del despliegue institucional deberán revisarse las condiciones de tratamiento, retención y transferencia de datos del proveedor, así como su incorporación al aviso de privacidad correspondiente.

### Referencias oficiales

- Política de privacidad de Turnstile: https://www.cloudflare.com/turnstile-privacy-policy/
- Validación del lado del servidor: https://developers.cloudflare.com/turnstile/get-started/server-side-validation/

Fecha de consulta: 30/11/2026.

## Configuración de proxy inverso y rate limiting

El rate limiting del formulario de contacto utiliza la dirección IP obtenida mediante `req.ip` de Express.

Actualmente se mantiene la configuración predeterminada `trust proxy = false`.

Antes del despliegue institucional deberá confirmarse con el responsable de infraestructura si el backend estará ubicado detrás de un proxy inverso.

En caso afirmativo, deberá configurarse la confianza exclusivamente en los intermediarios autorizados y verificarse que las cabeceras reenviadas no permitan falsificar la dirección IP del visitante.

La configuración deberá evitar tanto la evasión del límite de solicitudes como la asignación de un contador compartido a todos los visitantes por identificar únicamente la IP del proxy.

La configuración definitiva y su verificación quedan pendientes hasta conocer la topología del despliegue institucional.

Referencia: https://expressjs.com/guide/behind-proxies/

## Validación manual — AUD-19

El procedimiento de prueba manual mediante SMTP local, su configuración, resultados y evidencias visuales se encuentran documentados en:

- [Validación manual SMTP — AUD-19](./validation.md)

## Validación automatizada de seguridad — AUD-20

### Objetivo

Verificar mediante pruebas automatizadas que el endpoint público `POST /api/contacto` no permita modificar arbitrariamente los destinatarios o las cabeceras SMTP, evadir los controles de validación, omitir la verificación antibot o superar el límite de solicitudes configurado.

### Metodología

Se utilizó Jest y Supertest para ejecutar peticiones HTTP contra la aplicación Express real.

Se conservaron los servicios y mecanismos de validación del backend, simulando exclusivamente las dependencias externas necesarias para las pruebas:

- Transporte SMTP de Nodemailer mediante un mock de `sendMail`.
- Respuestas de Cloudflare Turnstile mediante un mock de `fetch`.
- Acceso a la base de datos.
- Reloj del sistema para verificar la recuperación del rate limiting.

No se utilizaron credenciales institucionales, destinatarios reales ni conexiones SMTP externas.

### Organización de las pruebas

| Archivo | Responsabilidad | Pruebas |
|---|---|---:|
| `Backend/tests/integration/contact.transport.security.test.js` | Transporte SMTP, anti-relay y validaciones | 43 |
| `Backend/tests/integration/contact.abuse.security.test.js` | CAPTCHA, rate limiting y prevención de abuso | 12 |
| `Backend/tests/helpers/contactSecurityMocks.js` | Infraestructura compartida de testing | — |
| **Total** | | **55** |

### Cobertura de escenarios

| Control verificado | Resultado |
|---|---|
| Acceso anónimo conforme a AUD-00 | Aprobado |
| Resolución de las 11 dependencias autorizadas | Aprobado |
| Rechazo de campos SMTP arbitrarios | Aprobado |
| Validación de tipos, formatos y longitudes | Aprobado |
| Rechazo de caracteres CR, LF y NUL en campos de cabecera | Aprobado |
| Conservación de mensajes legítimos multilínea | Aprobado |
| Rechazo de tokens CAPTCHA inválidos o ausentes | Aprobado |
| Verificación de acción y hostname de Turnstile | Aprobado |
| Bloqueo ante indisponibilidad de Turnstile | Aprobado |
| Respuesta HTTP 429 al superar el límite | Aprobado |
| Recuperación al finalizar la ventana temporal | Aprobado |
| Resistencia frente a cabeceras X-Forwarded-For manipuladas | Aprobado |
| Prevención de evasión mediante cambios de email y dependencia | Aprobado |
| Tratamiento de errores SMTP sin exposición de información interna | Aprobado |

### Defectos detectados y corregidos

Durante la implementación de las pruebas se identificaron inconsistencias en el orden de validación y normalización de los campos `nombre` y `email`.

La normalización eliminaba determinados saltos de línea antes de que pudieran ser rechazados por las validaciones posteriores.

Se modificó `Backend/utils/contactValidation.js` para comprobar los caracteres CR, LF y NUL antes de normalizar los campos utilizados en las cabeceras del correo.

El cambio conserva la posibilidad de enviar mensajes legítimos con múltiples líneas en el cuerpo del correo.

Los defectos detectados no constituyen por sí mismos evidencia de una inyección SMTP explotable.

### Configuración de proxy

Se verificó que, bajo la configuración actual de Express (`trust proxy = false`), las cabeceras X-Forwarded-For proporcionadas arbitrariamente por el cliente no permiten evadir el rate limiting.

Esta prueba no valida una infraestructura con proxy inverso. Cualquier modificación futura de la topología de despliegue requerirá una nueva evaluación.

### Reproducción de las pruebas

Desde el directorio `Backend`:

```bash
npm ci
npm test -- --verbose contact.transport.security.test.js contact.abuse.security.test.js
```

Para verificar regresiones en el backend completo:

```bash
npm test
```

### Resultado de las pruebas específicas

| Indicador | Resultado |
|---|---:|
| Suites aprobadas | 2/2 |
| Pruebas aprobadas | 55/55 |
| Pruebas fallidas | 0 |
| Envíos SMTP reales | 0 |

### Limitaciones

Las pruebas verifican el comportamiento del backend bajo condiciones controladas. No sustituyen una validación de infraestructura de producción, una prueba de carga ni una evaluación integral de seguridad.
La actualización de dependencias vulnerables se realizará como una tarea de remediación independiente de AUD-20.