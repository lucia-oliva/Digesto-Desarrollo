# Plan de implementación de CQ-09

**Rama** `fix/cq-09-atomicidad-y-rollback`. **Base** `server-desarrollo/main` en `debb1057a10e4879510afc71ecc8000e2ca2f78a`. La implementación está en el commit `e8d5f98`.

## 1. Preparar la base de datos

El dump usaba MyISAM. **En instalaciones existentes, aplicar [la migración](../../db/migrations/CQ-09-innodb.sql) en la base del Digesto antes de habilitar el código nuevo**. Programar la conversión con las escrituras detenidas hasta que las cinco tablas estén en InnoDB. Las instalaciones desde el dump actualizado ya crean las tablas con ese motor. La migración se probó en una base descartable, sin aplicarla a bases de usuarios.

## 2. Coordinar las escrituras y el PDF

Las rutas de normativa autentican, validan y autorizan. Alta y edición aceptan JSON o multipart con los campos `datos` (JSON) y `file` (PDF). Los formularios envían una solicitud por operación. La ruta de archivo almacenada la decide el servidor. Un alta sin PDF guarda una cadena vacía y una edición sin PDF conserva la referencia vigente. Las rutas independientes de subida de archivos siguen disponibles para sus clientes.

[El servicio de normativa](../../Backend/services/normativa.js) coordina normativa, relaciones, etiquetas, asociaciones y auditoría. Baja lógica, restauración y publicación bloquean la fila antes de validar la transición. Cada operación pasa el mismo ejecutor a los servicios participantes. El helper confirma después del último éxito y libera la conexión en finally. Cuando auditoría devuelve `ok: false`, el coordinador lanza una excepción. El contrato de retorno de auditoría sigue disponible para otros llamadores. AUD-13 ya aportaba el actor autenticado mediante `req.user.sub`. El alta exitosa verifica ese ID en normativa y auditoría.

[Multer y el coordinador de archivo](../../Backend/services/normativaArchivo.js) usan el mismo directorio para el temporal y el definitivo. En un reemplazo se lee y bloquea la fila original. El servidor mueve el temporal a un nombre único, guarda esa referencia junto con las asociaciones y registra la auditoría. Si falla una escritura, la base revierte y finally elimina el archivo de este intento. Después del COMMIT se retira el PDF anterior si ninguna normativa lo referencia. Un error de limpieza posterior se registra. Un corte del proceso entre disco y base, o una desconexión que deje indeterminado el resultado del COMMIT, queda fuera de los fallos intermedios ensayados.

## 3. Verificar el rollback

El commit `e6a32f3` incorpora las pruebas de integración, las del helper y MariaDB en GitHub Actions. Los comandos, las observaciones por escenario y el texto para publicar en la página de auditoría están en [la validación](validation.md).
