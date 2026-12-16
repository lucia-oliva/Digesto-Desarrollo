# CQ-09 · Guardado y rollback de normativas

**Rama** `fix/cq-09-atomicidad-y-rollback`. **Base** `server-desarrollo/main` en `debb1057a10e4879510afc71ecc8000e2ca2f78a`. La implementación está en el commit `e8d5f98`.

## Diagnóstico y despliegue

Antes del cambio, Supertest ejecutó un alta JSON válida con un trigger que rechazó el INSERT en auditoria_normativa. El servicio real capturó el error y devolvió `ok: false`. La aserción conjunta de HTTP 500 y estado original falló. El servidor respondió 201 y una segunda conexión leyó la normativa, una relación, una etiqueta nueva y su asociación. La tabla de auditoría quedó vacía.

El dump usaba MyISAM. **En instalaciones existentes, aplicar [la migración](../db/migrations/CQ-09-innodb.sql) en la base del Digesto antes de habilitar el código nuevo**. Programar la conversión con las escrituras detenidas hasta que las cinco tablas estén en InnoDB. Las instalaciones desde el dump actualizado ya crean las tablas con ese motor. La migración se probó en una base descartable, sin aplicarla a bases de usuarios.

## Límite de la operación

Las rutas de normativa autentican, validan y autorizan. Alta y edición aceptan JSON o multipart con los campos `datos` (JSON) y `file` (PDF). Los formularios envían una solicitud por operación. La ruta de archivo almacenada la decide el servidor. Un alta sin PDF guarda una cadena vacía y una edición sin PDF conserva la referencia vigente. Las rutas independientes de subida de archivos siguen disponibles para sus clientes.

[El servicio de normativa](../Backend/services/normativa.js) coordina normativa, relaciones, etiquetas, asociaciones y auditoría. Baja lógica, restauración y publicación bloquean la fila antes de validar la transición. Cada operación pasa el mismo ejecutor a los servicios participantes. El helper confirma después del último éxito y libera la conexión en finally. Cuando auditoría devuelve `ok: false`, el coordinador lanza una excepción. El contrato de retorno de auditoría sigue disponible para otros llamadores. AUD-13 ya aportaba el actor autenticado mediante `req.user.sub`. El alta exitosa verifica ese ID en normativa y auditoría.

[Multer y el coordinador de archivo](../Backend/services/normativaArchivo.js) usan el mismo directorio para el temporal y el definitivo. En un reemplazo se lee y bloquea la fila original. El servidor mueve el temporal a un nombre único, guarda esa referencia junto con las asociaciones y registra la auditoría. Si falla una escritura, la base revierte y finally elimina el archivo de este intento. Después del COMMIT se retira el PDF anterior si ninguna normativa lo referencia. Un error de limpieza posterior se registra. Un corte del proceso entre disco y base, o una desconexión que deje indeterminado el resultado del COMMIT, queda fuera de los fallos intermedios ensayados.

## Reproducción

Con Node y las dependencias instaladas, iniciar una MariaDB descartable. Por ejemplo, desde PowerShell con Docker disponible:

```powershell
docker run -d --rm --name cq09-test -p 127.0.0.1:43369:3306 -e MARIADB_ROOT_PASSWORD=cq09-test mariadb:11.8
docker exec cq09-test healthcheck.sh --connect --innodb_initialized
```

Una vez lista, desde la raíz del repositorio:

```powershell
cd Backend
$env:CQ09_MARIADB_PORT = "43369"
$env:CQ09_MARIADB_PASSWORD = "cq09-test"
npm test -- normativa.atomicidad db.transaction fileService.rollback
npm test
cd ../Digesto
npm run lint
npm run build
docker stop cq09-test
```

La suite crea su propio esquema con UUID y un directorio temporal exclusivo. Extrae el DDL del dump, recrea las cinco tablas como MyISAM, aplica la migración y verifica el motor. Una conexión externa al pool instala triggers y lee las filas completas después de cada respuesta. Una tabla testigo MyISAM exclusiva de la prueba permite comprobar que el trigger se ejecutó incluso tras el rollback. Los archivos se inspeccionan antes de limpiar. Sin `CQ09_MARIADB_PORT`, Jest omite esta suite de integración. GitHub Actions configura el puerto y la contraseña del servicio MariaDB.

## Evidencia local

| Escenario | Punto donde se fuerza el fallo | Estado esperado | Estado observado | Prueba que lo verifica |
|---|---|---|---|---|
| Primera reproducción | INSERT auditoria_normativa | 500 y filas originales | Antes, 201 y alta parcial. Después, 500 y filas originales | alta revierte al fallar la auditoría |
| Alta con PDF | INSERT normativa | Sin filas ni PDF del intento | 500, cinco tablas y directorio originales | alta con PDF y fallo en normativa |
| Alta con relación | INSERT relacion | Se revierte la normativa | 500, filas y archivos originales | alta con PDF y fallo en relacion |
| Alta con etiqueta nueva | INSERT tag | Se revierten normativa, relación y vínculo a etiqueta compartida | 500, asociación original intacta | alta con PDF y fallo en tag |
| Alta con asociaciones | INSERT tag_normativa de la nueva etiqueta | Se revierte también esa etiqueta | 500, cinco tablas originales y sólo el PDF previo | alta con PDF y fallo en tag_normativa |
| Alta con auditoría | INSERT auditoria_normativa | Se revierte el alta completa | 500, sin filas parciales ni archivos del intento | alta con PDF y fallo en auditoria_normativa |
| Edición con reemplazo | INSERT relacion o INSERT auditoria_normativa | Recuperar datos, asociaciones, ruta y contenido anteriores | 500 en ambos casos, filas idénticas y bytes originales | reemplazo falla en %s |
| Baja, restauración y publicación | INSERT auditoria_normativa después del UPDATE | Conservar el estado y los eventos previos | 500 en los tres casos, tablas idénticas | %s %s revierte el estado |
| Alta completa | Sin fallo | Asociaciones, evento y PDF persistentes | 201, actor 7, destino legible con los bytes enviados | alta completa con PDF |
| Edición completa | Sin fallo | La ruta identifica el nuevo PDF y se retira el anterior | 200, evento de modificación y sólo el archivo referenciado | el reemplazo confirmado retira el PDF anterior |
| Helper de transacción | Segunda consulta o ejecución exitosa | BEGIN, dos consultas en la misma conexión, ROLLBACK o COMMIT y liberación | Secuencia exacta en ambos caminos | transaction, éxito=%s |
| Servicio de archivos existente | UPDATE lanza error o afecta cero filas | Eliminar el definitivo del intento | Ausente en ambos casos | fileService.rollback.test.js |

Localmente se usó MariaDB 10.4.32. Pasaron las 17 pruebas específicas y las 434 pruebas de regresión (22 suites), el lint y el build de producción del frontend. El backend carece de scripts propios de lint y build. La configuración de CI incluye MariaDB 11.8. No hubo corrida remota de esta rama.

## Texto para la página de auditoría

La fuente de las entradas AUD-21 y AUD-22 no se encontró en el repositorio. Su publicación queda pendiente.

- **AUD-21 · Cerrada en la rama.** Alta, edición, baja lógica, restauración y publicación confirman la acción y su auditoría en una transacción InnoDB. El PDF anterior se conserva ante rollback. Implementación `e8d5f98`, con migración para instalaciones existentes.
- **AUD-22 · Cerrada en la rama.** Jest y Supertest verificaron rollback y persistencia desde otra conexión MariaDB y comprobaron los archivos antes de la limpieza. Pasaron 17 pruebas específicas y la regresión completa de 434 pruebas. Ver [integración](../Backend/tests/integration/normativa.atomicidad.test.js), [contrato transaccional](../Backend/tests/unit/db.transaction.test.js) y [compensación del servicio de archivos](../Backend/tests/unit/fileService.rollback.test.js). Validación local completa, ejecución remota pendiente.
