# Validación de CQ-09 · AUD-21 y AUD-22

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

## Verificación posterior de comentarios y resumen

Antes de la corrección, el alta y la edición guardaban el comentario en MariaDB, pero los endpoints de vínculos omitían el campo. Además, al editar varias acciones sobre una misma normativa, el formulario identificaba el vínculo por normativa de destino y podía actualizar la fila equivocada. Ahora la edición usa el ID de la relación y el modal conserva su borrador fuera de los datos que se envían a verificar.

- En Chrome se editó **Complementa**, se agregó **Deroga** y se canceló otra selección. El resumen conservó el comentario de **Modifica** y mostró los de las otras dos acciones. No apareció `editingSelectedKey`.
- La prueba de integración **cada vínculo conserva su comentario en ambas fichas después de editar** usa dos acciones con el mismo destino. Comprueba el alta, la modificación de una sola relación, las filas leídas desde una conexión independiente y las consultas HTTP de ambos sentidos. También verifica que una consulta pública no reciba el comentario de una normativa complementaria despublicada.
- En una comprobación adicional se cargaron en Chrome las respuestas HTTP de una base descartable. Las dos fichas mostraron los comentarios tanto en la vista pública como en la administrativa. La prueba del formulario en Chrome y la integración HTTP se ejecutaron por separado.
- Después de cada rollback de baja, restauración y publicación, la prueba retira el trigger, repite la acción y verifica el estado y el evento confirmados. La regresión final pasó con **435 pruebas en 22 suites**, además del lint y el build. Los dos `npm audit --audit-level=high` quedaron sin resultado por falta de resolución DNS del registro npm.

