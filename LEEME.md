# Prototipo del formulario de reporte (versión prototipo-0.2)

Página web instalable (PWA) que guarda reportes de peligros en la vía dentro del celular, aun sin señal. Todavía no envía nada a la nube.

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
| `tipo` | Botón: huaico, deslizamiento, otro |
| `paso` | Botón: si, con_dificultad, no |
| `comentario` | Opcional |
| `foto` | Cámara, reducida a 1600 px de lado mayor (JPEG 80 %) |
| `enviado` | `false` hasta que exista la nube |

«Descargar reportes (GeoJSON)» exporta todos los reportes sin las fotos, para abrirlos en QGIS.

## Archivos

| Archivo | Qué es |
|---|---|
| `index.html`, `estilo.css` | Formulario |
| `app.js` | GPS, foto, guardado local y exportación |
| `sw.js` | Guarda la página para abrirla sin señal |
| `manifest.json`, `icono-*.png` | Datos para instalarla en el celular |
| `servidor.mjs` | Servidor local de prueba (Node, sin dependencias) |
