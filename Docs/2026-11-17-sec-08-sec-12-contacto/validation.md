# Validación manual de envío SMTP — AUD-19

## Identificación

| Campo | Valor |
|---|---|
| Issue | AUD-19 |
| Hallazgo principal | SEC-08 — Relay de correo público |
| Hallazgo complementario | SEC-12 — Rate limiting del formulario de contacto |
| Criticidad | Alta (P1) |
| Responsable | Lucía |
| Fecha de ejecución | 30/11/2026 |
| Tipo de prueba | Manual / Integración |
| Entorno | Desarrollo local con Docker |

## Objetivo

Verificar el funcionamiento del formulario público de contacto mediante un servidor SMTP de prueba, sin utilizar la cuenta de correo institucional, credenciales reales de SMTP ni destinatarios externos.

## Entorno de prueba

La prueba se realizó mediante Docker Desktop, utilizando los siguientes componentes:

| Componente | Contenedor |
|---|---|
| Frontend React/Vite | digesto-frontend |
| Backend Express | digesto-backend |
| Base de datos MariaDB | digesto-db |
| Servidor SMTP de prueba | digesto-mailpit |

Se utilizó el dump sanitizado disponible en `db/bs_digesto.sql`.

Los contenedores se comunicaron mediante la red `digesto_default`.

Mailpit se incorporó como servidor SMTP local para capturar los mensajes sin entregarlos a destinatarios externos.

## Adaptación del transporte SMTP

Se incorporaron dos variables de entorno para permitir el uso de un transporte SMTP de prueba:

```env
MAIL_TEST_LOCAL=false
MAIL_TEST_HOST=127.0.0.1
```

El modo de prueba:

- Se encuentra desactivado por defecto.
- Solo puede habilitarse cuando `NODE_ENV=development`.
- Utiliza el puerto SMTP 1025.
- No requiere credenciales SMTP.
- Conserva las validaciones del formulario y la resolución de destinatarios autorizados.

El funcionamiento habitual mediante Gmail permanece disponible cuando el modo de prueba está desactivado.

## Configuración utilizada

Para ejecutar la prueba se utilizó una configuración temporal de Docker Compose que reemplazó las variables SMTP y los destinatarios del backend sin modificar las credenciales institucionales de correo.

```env
NODE_ENV=development
MAIL_TEST_LOCAL=true
MAIL_TEST_HOST=digesto-mailpit
MAIL_USER=digesto@example.test
MAIL_PASS=
CONTACT_RECIPIENT_EXACTAS=exactas@example.test
```

Los demás destinatarios autorizados también fueron reemplazados temporalmente por direcciones ficticias del dominio `example.test`.

## Procedimiento de prueba

### 1. Iniciar Mailpit

```powershell
docker run -d --name digesto-mailpit -p 127.0.0.1:8025:8025 -p 127.0.0.1:1025:1025 axllent/mailpit
```

### 2. Conectar Mailpit a la red de Digesto

```powershell
docker network connect digesto_default digesto-mailpit
```

### 3. Verificar la resolución DNS

```powershell
docker exec digesto-backend node -e "require('dns').lookup('digesto-mailpit', (err, address) => console.log(err || address))"
```

Resultado obtenido:

```text
172.18.0.5
```

La dirección IP es dinámica y puede variar entre ejecuciones.

### 4. Verificar la conectividad SMTP

```powershell
docker exec digesto-backend node -e "const s = require('net').connect(1025, 'digesto-mailpit', () => { console.log('Conexion SMTP OK'); s.end(); }); s.setTimeout(5000, () => s.destroy(new Error('Timeout'))); s.on('error', e => { console.error(e.message); process.exitCode = 1; });"
```

Resultado obtenido:

```text
Conexion SMTP OK
```

### 5. Habilitar el transporte SMTP de prueba

Se recreó únicamente el contenedor del backend mediante una configuración temporal de Docker Compose.

Se verificó que:

- El modo SMTP de prueba estuviera habilitado.
- El host SMTP correspondiera a Mailpit.
- Los destinatarios configurados fueran ficticios.
- No se utilizara una contraseña SMTP institucional.

### 6. Enviar el formulario

1. Acceder al frontend mediante `http://localhost:5173`.
2. Seleccionar la dependencia correspondiente.
3. Abrir el formulario de contacto.
4. Completar los campos requeridos.
5. Completar la verificación antibot.
6. Enviar el mensaje.

### 7. Verificar la recepción

Acceder a la interfaz web de Mailpit:

http://localhost:8025

Abrir el mensaje recibido e inspeccionar su contenido y sus cabeceras.

## Resultado

Se comprobó la recepción de un mensaje en el servidor SMTP local mediante el formulario de contacto.

La prueba se realizó utilizando destinatarios ficticios y sin utilizar credenciales SMTP institucionales.

Los valores esperados para la inspección de cabeceras son:

| Cabecera | Valor esperado |
|---|---|
| From | digesto@example.test |
| To | exactas@example.test |
| Reply-To | visitante@example.test |
| Content-Type | text/plain |
| Cc / Bcc | Ausentes |

Las capturas adjuntas permiten contrastar las cabeceras y el contenido del mensaje recibido con los valores esperados.

## Evidencia visual

### Mensaje recibido en Mailpit

![Mensaje recibido mediante SMTP local](./evidencia/smtp-mailpit-message.png)

### Cabeceras del mensaje

![Cabeceras del correo recibido](./evidencia/smtp-mailpit-headers.png)

## Pruebas automatizadas complementarias

La implementación original incorporó las siguientes pruebas:

- `Backend/tests/integration/contact.security.test.js`
- `Backend/tests/unit/nodemailer.test.js`
- `Backend/tests/unit/turnstile.test.js`

Estas pruebas cubren el rechazo de destinatarios arbitrarios, validación de datos, manipulación de cabeceras SMTP, verificación antibot, limitación de solicitudes y manejo de errores.

### Pruebas de regresión — 30/11/2026

Después de incorporar el transporte SMTP local, se ejecutó nuevamente la suite completa de pruebas del backend.

Durante la primera ejecución se detectó un fallo en `turnstile.test.js`, causado por la dependencia de las variables de entorno del contenedor.

Se corrigió el aislamiento de las variables de entorno de la prueba, utilizando valores ficticios y una respuesta simulada de Turnstile con el hostname correspondiente.

No se modificaron los controles de seguridad de Turnstile.

Comando ejecutado:

```powershell
docker exec -e MAIL_TEST_LOCAL=false digesto-backend npm test
```

Resultado final:

| Comprobación | Resultado |
|---|---|
| Suites aprobadas | 18/18 |
| Pruebas aprobadas | 364/364 |
| Pruebas fallidas | 0 |
| Estado | Aprobado |

La incorporación del transporte SMTP local no produjo regresiones detectables por la suite existente.

## Conclusión

La recepción del mensaje mediante Mailpit aporta evidencia del funcionamiento del transporte SMTP de prueba y del flujo legítimo del formulario público de contacto.

La prueba manual complementa las pruebas automatizadas de seguridad, pero no sustituye la verificación de los casos adversariales previstos en AUD-20.

La configuración definitiva de `trust proxy` deberá verificarse con el responsable de infraestructura antes del despliegue institucional.

## Documentación relacionada

- [Configuración y seguridad del formulario de contacto](./README.md)
- [Pull request de implementación original](https://github.com/lucia-oliva/Digesto-Desarrollo/pull/18)
- [Ejecución original de CI](https://github.com/lucia-oliva/Digesto-Desarrollo/actions/runs/44601143515)