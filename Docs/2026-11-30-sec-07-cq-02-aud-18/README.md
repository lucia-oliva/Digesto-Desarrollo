# AUD-18 — Auditoría de dependencias y reproducibilidad

- Hallazgos: SEC-07 y CQ-02.
- Criticidad original: alta.
- Rama real: `test/sec-07-audit-reproducibility`.
- Commit de código verificado: `17fb3308d506e3e1c20ce1e1bedcd1b11f7d1b70`.
- Estado: verificación técnica de la rama satisfactoria; integración y verificación final en `main` pendientes.

## Objetivo y correcciones

Verificar que las dependencias del backend y frontend puedan instalarse a partir de los lockfiles versionados y que no presenten vulnerabilidades altas o críticas conocidas en la auditoría ejecutada. Se actualizaron dependencias, se resolvieron conflictos de integración y se recuperó el lockfile del backend desde el commit entrante de `main`, sincronizándolo con `npm install --package-lock-only --ignore-scripts`. La verificación posterior se realizó con `npm ci`, sin regenerar los lockfiles. También se conservó la corrección de aislamiento de las variables de entorno del test de Turnstile.

## Evidencias de instalación y auditoría

Se verificó el mismo commit en un worktree separado (`digesto-audit-clean`) y en contenedores temporales Linux/amd64, con los manifiestos y lockfiles del worktree montados en modo de solo lectura y copiados a un directorio temporal vacío. El worktree no presentó cambios versionados al finalizar.

| Comprobación | Backend | Frontend |
| --- | --- | --- |
| `npm ci` en Windows | Correcto | Correcto |
| `npm ci --include=dev` en Docker | Correcto | Correcto |
| Node / npm en Docker | 20.20.2 / 10.8.2 | 20.20.2 / 10.8.2 |
| Paquetes instalados en Docker | 466 | 300 |
| Auditoría completa: críticas | 0 | 0 |
| Auditoría completa: altas | 0 | 0 |
| Auditoría completa: moderadas | 18 | 0 |
| `npm audit --omit=dev` | 0 vulnerabilidades | 0 vulnerabilidades |

En Docker se ejecutó `npm audit --audit-level=high`: se conservaron en la salida los hallazgos moderados, sin que estos impidieran continuar. El umbral no equivale a excluir dichos hallazgos del informe.

## Pruebas funcionales y CI

- Backend: `npm test`, 18/18 suites y 364/364 tests aprobados, incluido Turnstile.
- Frontend: `npm run lint` y `npm run build` aprobados (Vite 6.4.6).
- GitHub Actions: checks aprobados según la verificación comunicada por la responsable; enlace de ejecución pendiente de adjuntar.

## Riesgo residual y excepción propuesta

Persisten 18 hallazgos moderados reportados por npm en la cadena de dependencias de desarrollo de Jest, relacionados con estos avisos:

- `glob`: [GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4).
- `minimatch`: [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249).

La auditoría de dependencias de producción no detectó vulnerabilidades. Esto no elimina el riesgo en desarrollo o CI. npm propone `npm audit fix --force`, que instalaría Jest 29.7.0 en lugar de la versión mayor 30. Se propone no aplicar ese cambio incompatible en este issue y reevaluar las dependencias cuando exista una actualización compatible. La excepción queda documentada para revisión; no se presume aprobación formal.

Advertencias no bloqueantes observadas: obsolescencia de `glob@10.5.0` y `eslint@9.39.5`; npm en Windows también informó scripts pendientes de revisión de `@parcel/watcher@2.6.0` y `esbuild@0.25.12`. No se modificó la política de scripts para silenciar esas advertencias.

## Repetición de las verificaciones

Desde cada directorio (`Backend` y `Digesto`):

```sh
node -v
npm -v
npm ci --include=dev
npm audit --audit-level=high
npm audit --omit=dev
```

Ejecutar `npm test` en `Backend` y `npm run lint` y `npm run build` en `Digesto`. Registrar el SHA con `git rev-parse HEAD` y verificar que `git status --short` no devuelva cambios. No ejecutar `npm install` ni `npm audit fix` durante la verificación de reproducibilidad.

## Alcance y cierre

La evidencia corresponde al commit indicado, no al commit final de `main`. La prueba en Docker valida la instalación limpia de dependencias en Linux con imágenes existentes; no certifica una reconstrucción completa de las imágenes ni una auditoría de seguridad integral del sistema. Los resultados de npm audit reflejan los avisos disponibles al momento de su ejecución.

Pendiente: adjuntar el PR y ejecución de CI, revisar la excepción residual, integrar la rama en `main`, repetir las verificaciones sobre el SHA final integrado y registrar el resultado en la planilla de control AUD-18.
