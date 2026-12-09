# Evaluación comparativa de calidad del código — Digesto UNLaR

> **Trabajo final de grado:** Reingeniería del sistema web Digesto UNLaR  
> **Herramienta:** SonarQube Community Build  
> **Evaluación:** 8–9 de diciembre de 2026  
> **Objeto de estudio:** código fuente del sistema anterior y del sistema reingenierizado.

## 1. Propósito de la evaluación

La reingeniería del Digesto UNLaR reemplazó una implementación basada en PHP y JavaScript por una arquitectura con React en el frontend y Node.js/Express en el backend. Para evaluar el resultado desde la perspectiva de la calidad interna del software, se realizó un análisis estático comparativo de ambas implementaciones.

El propósito fue obtener evidencia cuantitativa sobre seguridad, confiabilidad, mantenibilidad y duplicación del código, identificar problemas concretos y reconocer oportunidades de mejora. 
Esta evaluación se realizó sobre las implementaciones disponibles; no constituye una medición previa al desarrollo ni una demostración causal de que el cambio tecnológico, por sí solo, explique las diferencias encontradas.

## 2. Herramienta y metodología

### 2.1. ¿Cómo se utilizó SonarQube?

SonarQube analiza el código fuente mediante reglas específicas de cada lenguaje. Detecta patrones asociados con defectos, seguridad, accesibilidad, mantenibilidad y otras buenas prácticas; calcula métricas de duplicación y permite consultar la cobertura suministrada por herramientas de pruebas. Los resultados se visualizan en un dashboard y se contrastan con condiciones de calidad mediante el *Quality Gate*.

La instancia se ejecutó localmente mediante Docker Desktop. Se crearon dos proyectos independientes y se utilizó SonarScanner para procesar las fuentes. Los hallazgos se revisaron en su contexto antes de interpretar los resultados. Se conservaron los hallazgos válidos o inciertos y se documentaron las clasificaciones de falsos positivos y los cambios correctivos.

| Elemento | Configuración documentada |
|---|---|
| SonarQube Community Build | `26.12.0.136340` |
| SonarScanner CLI | `8.5.0.16571` |
| Analizador JavaScript | `14.6 (build 46571)` |
| Analizador PHP | `4.3.0.27406` |
| Perfil de calidad | Sonar way core: 200 reglas JavaScript y 78 PHP |
| Quality Gate | Sonar way |
| Entorno | Windows, Docker Desktop / WSL2 |

### 2.2. Alcance

| Criterio | Digesto anterior | Digesto nuevo |
|---|---|---|
| Lenguajes analizados | PHP y JavaScript | JavaScript / JSX |
| Fuentes | Aplicación web anterior | Backend y frontend propios |
| Pruebas automatizadas | Sin reporte de cobertura importado | Pruebas separadas de producción; cobertura registrada |
| Proyecto SonarQube | `digesto-viejo-php-metodologia` | `digesto-nuevo-js-metodologia` |
| Tamaño aproximado (dashboard) | 13 mil líneas de código | 15 mil líneas de código |

Se excluyeron documentos PDF, carpetas `archivos`, dependencias, bibliotecas externas identificadas y artefactos generados. El objetivo fue medir el código propio. El análisis no abarca la totalidad de SQL, CSS, infraestructura y comportamiento en ejecución.

### 2.3. Criterios de lectura

Se utiliza la clasificación por dimensiones de calidad que muestran los dashboards finales (seguridad, confiabilidad y mantenibilidad). Un mismo hallazgo puede afectar más de una dimensión; por lo tanto, sus cantidades **no deben sumarse** como si fueran problemas independientes. Los ratings se expresan en una escala de A a E, donde A es la calificación más favorable.

## 3. Resultados comparativos

Los siguientes valores corresponden a las capturas finales del 9 de diciembre de 2026, en la vista *Overall Code* (código completo), salvo el estado del Quality Gate, que se presenta por separado.

| Indicador | Digesto anterior | Digesto nuevo | Interpretación |
|---|---:|---:|---|
| Hallazgos abiertos de seguridad | 17 | 0 | Reducción del 100 % |
| Rating de seguridad | E | A | Mejora |
| Hallazgos abiertos de confiabilidad | 217 | 22 | Reducción del 89,9 % |
| Rating de confiabilidad | C | C | Sin cambio de rating |
| Hallazgos abiertos de mantenibilidad | 5 | 18 | Aumento de 13 hallazgos |
| Rating de mantenibilidad | A | A | Sin cambio de rating |
| Duplicación | 39,4 % | 5,6 % | Reducción de 33,8 puntos porcentuales (85,8 % relativa) |
| Hallazgos aceptados | 0 | 1 | Un hallazgo válido no corregido en el nuevo |
| Quality Gate | Passed | Passed | Ambos cumplen las condiciones evaluadas |

![Comparación general de los proyectos](capturas/10-comparacion-proyectos.webp)

*Figura 1. Vista conjunta de los dos proyectos en SonarQube.*

| Digesto anterior | Digesto nuevo |
|---|---|
| ![Resumen anterior](capturas/01-resumen-digesto-anterior.webp) | ![Resumen nuevo](capturas/02-resumen-digesto-nuevo.webp) |

*Figuras 2 y 3. Resumen de calidad del código completo de ambas implementaciones.*

## 4. Interpretación de los hallazgos

### 4.1. Seguridad

El sistema anterior registra 17 hallazgos abiertos y una calificación E. Entre los patrones identificados en la revisión técnica se encontraron credenciales incorporadas en el código, referencias HTTP, recursos externos sin verificación de integridad y uso de generación pseudoaleatoria en nombres de archivos. Su relevancia y explotabilidad dependen del contexto de ejecución.

El sistema nuevo registra cero hallazgos abiertos de seguridad y calificación A. La revisión documentó un falso positivo asociado a una etiqueta de interfaz y un hallazgo aceptado asociado a SMTP de desarrollo. Este último no fue corregido: su aceptación depende de que el transporte de pruebas se mantenga deshabilitado en producción. No se verificó el entorno productivo real.

| Digesto anterior | Digesto nuevo |
|---|---|
| ![Seguridad anterior](capturas/03-seguridad-digesto-anterior.webp) | ![Seguridad nuevo](capturas/04-seguridad-digesto-nuevo.webp) |

*Figuras 4 y 5. Distribución de hallazgos de seguridad. El gráfico utiliza color para el rating y tamaño para la cantidad de hallazgos. La ausencia de burbujas en el nuevo coincide con cero hallazgos abiertos; no equivale a una garantía de seguridad.*

### 4.2. Confiabilidad

Los hallazgos abiertos disminuyeron de 217 a 22. El sistema anterior concentra numerosos problemas de asociación de etiquetas y controles de interfaz. El sistema nuevo conserva advertencias de estilo y accesibilidad. Aunque el volumen disminuyó un 89,9 %, ambos proyectos mantienen rating C en esta dimensión del dashboard.

La calificación y el número de hallazgos expresan aspectos diferentes. El rating no debe interpretarse como un porcentaje de confiabilidad, ni los hallazgos estáticos como fallos funcionales comprobados.

### 4.3. Mantenibilidad

Si bien aumentaron los hallazgos asociados a mantenibilidad y su esfuerzo estimado de remediación, ambas implementaciones conservan una calificación A. Los hallazgos del sistema reingenierizado corresponden principalmente a recomendaciones de estilo. Por otra parte, la reducción de la duplicación y de los indicadores de complejidad aporta evidencia favorable a la mantenibilidad del código. 

| Digesto anterior | Digesto nuevo |
|---|---|
| ![Mantenibilidad anterior](capturas/05-mantenibilidad-digesto-anterior.webp) | ![Mantenibilidad nuevo](capturas/06-mantenibilidad-digesto-nuevo.webp) |

*Figuras 6 y 7. Distribución de deuda técnica y tamaño del código por componente. El color representa el rating de mantenibilidad y el tamaño de la burbuja, los hallazgos. Las escalas de los ejes son distintas entre gráficos.*

### 4.4. Duplicación de código

| Sistema | Densidad de duplicación |
|---|---:|
| Anterior | 39,4 % |
| Nuevo | 5,6 % |
| Diferencia absoluta | −33,8 puntos porcentuales |
| Reducción relativa | 85,8 % |

La menor duplicación es un resultado favorable para la calidad interna: indica una menor proporción de líneas repetidas según los criterios de detección de SonarQube. Esto puede facilitar cambios y reducir la necesidad de mantener fragmentos equivalentes en múltiples archivos. 

| Digesto anterior | Digesto nuevo |
|---|---|
| ![Duplicación anterior](capturas/07-duplicacion-digesto-anterior.webp) | ![Duplicación nuevo](capturas/08-duplicacion-digesto-nuevo.webp) |

*Figuras 8 y 9. Distribución de líneas y bloques duplicados. El eje horizontal representa líneas de código y el vertical, líneas duplicadas. El tamaño representa bloques duplicados; el color verde en este gráfico no es una calificación de ausencia de duplicación. Las escalas son distintas.*

### 4.5. Cobertura y Quality Gate

Ambos sistemas muestran el Quality Gate en estado Passed. Este estado indica que se cumplieron las condiciones evaluadas.

![Quality Gate aprobado del sistema nuevo](capturas/09-quality-gate-digesto-nuevo.webp)

*Figura 10. Estado final del Quality Gate, 22 hallazgos abiertos/confirmados, duplicación del 5,6 % y cobertura global del 27 %.*


## 5. Problemas identificados y tratamiento

La revisión técnica previa distinguió los hallazgos reales o pendientes de aquellos clasificados como falsos positivos. Se realizaron dos correcciones en la gestión de sesión del frontend (`authProvider.jsx`) y una en la normalización de rutas del backend (`accessMatrix.js`). SonarQube registró esos tres hallazgos como corregidos. Las clasificaciones de falsos positivos, en cambio, no representan modificaciones funcionales del código.


| Regla | Cantidad | Descripción |
|---|---:|---|
| S7773 | 14 | Preferencia por `Number.parseInt` |
| S6845 | 2 | Uso de `tabIndex` en elementos no interactivos |
| S6848 | 2 | Interacción mediante clic en elementos no interactivos |
| S6853 | 4 | Asociación de etiquetas con controles |
| **Total** | **22** | **14 de estilo y 8 relacionados con accesibilidad** |

Estos hallazgos se conservan como oportunidades de mejora. Los relacionados con accesibilidad requieren validación complementaria mediante teclado, lector de pantalla y revisión de la interacción real.
En la validación previa se registraron 20 suites y 419 pruebas automatizadas aprobadas del backend, compilación correcta del frontend. 

## 6. Conclusión de la evaluación

La comparación estática proporciona evidencia favorable para la reingeniería en tres aspectos: reducción de hallazgos abiertos de seguridad, reducción del volumen de hallazgos de confiabilidad y disminución sustancial de la duplicación. Ambos sistemas mantienen la calificación A de mantenibilidad, aunque el nuevo presenta más hallazgos en esa dimensión.
La interpretación se limita al alcance, lenguajes, reglas y versiones analizadas. PHP y JavaScript poseen reglas diferentes y los proyectos no tienen idéntico tamaño ni arquitectura. La clasificación manual también influye en las métricas vigentes. Por ello, la evaluación constituye evidencia descriptiva comparativa, no una certificación de calidad o seguridad, ni una demostración de causalidad. Debe complementarse con pruebas funcionales, de seguridad dinámica y de accesibilidad.

