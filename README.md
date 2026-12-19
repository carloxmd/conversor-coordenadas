# coord · Conversor de coordenadas UTM ⇄ geográficas

Herramienta web para convertir coordenadas entre UTM y geográficas, y entre los datums **WGS84** y **PSAD56**, en las zonas **17S, 18S y 19S** del Perú. Pensada para levantamientos, expedientes y revisión de documentos con coordenadas antiguas en PSAD56.

## Qué hace

- **Un punto**: ingresas UTM (Este, Norte, zona) o geográficas (grados decimales o GMS) en WGS84 o PSAD56, y ves el punto en los dos datums y en los dos sistemas, con factor de escala UTM, convergencia de meridianos y el desplazamiento entre datums.
- **Lote o archivo**: pegas puntos o cargas un archivo **CSV, GeoJSON, Shapefile** (archivos sueltos o .zip) o **GeoPackage**. La app detecta el sistema, el datum y la zona desde los metadatos (.prj, campo `crs`, EPSG del GPKG) o, en un CSV, por los encabezados y el rango de los valores, y te pide confirmar lo que no puede deducir.
- Convierte puntos, líneas y polígonos (con huecos) vértice por vértice, conserva los atributos y añade `CRS_ORIG` y `TRANSF` (y las coordenadas, en capas de puntos).
- **Guarda en** CSV (Excel), KML (Google Earth, siempre WGS84), GeoJSON, Shapefile (.zip con .prj y .cpg UTF-8) o GeoPackage.
- **Ficha PDF** del punto o del lote, con los parámetros usados y la nota de exactitud.
- Zona de salida automática o forzada (zona extendida), con aviso cuando el punto queda lejos del meridiano central.
- **Parámetros personalizados** de 3 o 7 parámetros (vector de posición o marco de coordenadas) para usar transformaciones locales.

**Uso en línea:** https://carloxmd.github.io/conversor-coordenadas/ (cuando se publique)

## Exactitud

| Operación | Exactitud |
|---|---|
| UTM ⇄ geográficas en un mismo datum | < 1 mm (series de Krüger de orden 6, Karney 2011) |
| PSAD56 ⇄ WGS84 con EPSG:1208 | ± 6, 8 y 12 m por eje (≈ 16 m) |
| PSAD56 ⇄ WGS84 con parámetros personalizados | depende de los parámetros |

La transformación por defecto es [EPSG:1208](https://epsg.io/1208) (PSAD56 to WGS 84 (8), Perú continental): traslación geocéntrica dX −279, dY +175, dZ −379 m, DMA TR8350.2 (1987). Corrige el desplazamiento de unos cientos de metros entre datums, pero **no tiene precisión catastral ni registral**. Para eso se necesitan parámetros locales (puntos comunes en ambos datums) o los parámetros zonales de INGEMMET (DS 051-99-EM, DS 001-2002-EM, DS 025-2016-EM).

El sistema oficial del Perú es SIRGAS / REGGEN (RJ 079-2006-IGN-OAJ-DGC); para fines prácticos coincide con WGS84. La conversión es 2D: no transforma alturas.

## Estructura

```
index.html                 página
css/estilos.css            estilos
data/datums.js             elipsoides, datums y transformación EPSG:1208 (objeto JSON)
js/motor.js                funciones puras de cálculo, sin DOM (también corre en Node)
js/crs.js                  detección del sistema de referencia (EPSG / WKT) y .prj de salida
js/zip.js                  lectura y escritura de .zip
js/lectores.js             lectura de CSV, GeoJSON, Shapefile y GeoPackage
js/capas.js                conversión de capas y escritura en CSV, KML, GeoJSON, SHP y GPKG
js/ficha.js                ficha PDF con jsPDF
js/ui.js                   interfaz
js/vendor/                 jsPDF 4.2.1 y sql.js 1.17.0 (MIT); sql.js se carga solo al usar GeoPackage
tests/test.js              pruebas del motor: node tests/test.js
tests/test_formatos.js     pruebas de formatos: node tests/test_formatos.js
tests/referencias.json     valores de referencia calculados con PROJ
tests/datos/               capas de prueba generadas con GDAL
tests/generar_*.py         regeneran referencias y capas (requieren pyproj, pyogrio, shapely)
```

No necesita servidor ni compilación: se puede abrir `index.html` directamente.

## Pruebas

`node tests/test.js` compara el motor con PROJ 9.8 en 18 casos repartidos por el Perú (incluidos bordes de zona), en ambos datums y sentidos, más la transformación de 7 parámetros en las dos convenciones, la lectura de GMS y la lectura de lotes. Diferencia máxima en UTM: menor a 0.001 mm. `node tests/test_formatos.js` lee capas creadas con GDAL, las convierte, las escribe en cada formato y vuelve a leerlas (33 pruebas). Además, los archivos exportados se abrieron con GDAL 3.12 y sus coordenadas coinciden con PROJ.

## Aviso

Resultados orientativos. Verifica las coordenadas oficiales con la fuente que corresponda (SUNARP, IGN, INGEMMET o levantamiento de campo).

## Licencia

MIT. jsPDF y sql.js conservan sus propias licencias MIT.

---
Aplicativo desarrollado por MSc. Arq. Carlos Morales Dávila.
