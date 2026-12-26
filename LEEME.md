# Prototipo del formulario de reporte (versión prototipo-0.5)

Página web instalable (PWA) que guarda reportes de peligros en la vía dentro del celular, aun sin señal. Los envía a la nube cuando hay internet y muestra el código que asigna la base de datos (FEN-0001).

## Probar en la computadora

```powershell
node servidor.mjs
```

Abrir http://localhost:8790. En la computadora el GPS puede no estar disponible; la prueba real de ubicación es en el celular.

## Probar en el celular

El GPS y el modo sin señal piden HTTPS, así que la carpeta se publica en un alojamiento estático gratuito (por ejemplo GitHub Pages). En el celular:

1. Abrir el enlace una vez con señal y aceptar el permiso de ubicación.
2. Menú del navegador → «Agregar a la pantalla de inicio».
3. Desde entonces abre y guarda reportes sin señal.

## Qué guarda cada reporte

| Campo | Origen |
|---|---|
| `id` | Automático (código único, evita duplicados) |
| `fecha_hora` | Automático, hora del celular al tomar la foto |
| `lat`, `lon` | GPS, EPSG:4326 |
| `precision_m` | GPS, radio de precisión en metros |
| `gps_hora` | Hora de la lectura del GPS usada |
| `tipo` | Botón: deslizamiento, inundacion, huaico, dano_vial, otro |
| `tipo_detalle` | Texto escrito (80 caracteres como máximo) si se marcó «Otro»; vacío en los demás |
| `paso` | Condición de transitabilidad: restringido, corte_total |
| `canal` | Automático: `whatsapp` si llegó por el enlace del bot (`?c=wa`), `web` si no |
| `foto` | Cámara, reducida a 1600 px de lado mayor (JPEG 80 %) |
| `enviado`, `pendiente`, `codigo` | Estado del envío, solo en el celular |

Quien reporta no ve la lista ni la descarga. Para el equipo, abrir la página con `?equipo` al final: muestra los reportes guardados en ese celular y «Descargar reportes (GeoJSON)», sin las fotos, para QGIS.

## Al cambiar de versión

Cambiar el mismo número en `app.js` (`VERSION`), en `index.html` (`estilo.css?v=` y `app.js?v=`) y en `sw.js` (los dos archivos), y subir el número de `CACHE`. Si no coinciden, un celular puede mezclar la página nueva con estilos y botones anteriores.

## Envío

Cada reporte se guarda primero en el celular y luego se manda a la función `recibir-reporte` (carpeta `recepcion-reportes/`). Si no hay conexión, se reintenta cada 30 segundos y al volver el internet, siempre que la página esté abierta. Reenviar el mismo reporte no lo duplica. Los reportes guardados con versiones anteriores a la 0.5 no se envían. En `localhost` se usa un servidor de prueba (puerto 8791), no la base real.

## Archivos

| Archivo | Qué es |
|---|---|
| `index.html`, `estilo.css` | Formulario |
| `app.js` | GPS, foto, guardado local y exportación |
| `sw.js` | Guarda la página para abrirla sin señal |
| `manifest.json`, `icono-*.png` | Datos para instalarla en el celular |
| `servidor.mjs` | Servidor local de prueba (Node, sin dependencias) |
