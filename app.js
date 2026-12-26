"use strict";

const VERSION = "prototipo-0.3";
const PRECISION_BUENA_M = 20;
const VIGENCIA_FIJO_MS = 60000;
const LADO_MAX_FOTO = 1600;

// "otro", "si", "con_dificultad" y "no" son de la versión 0.2: siguen aquí para mostrar reportes ya guardados.
const TEXTO_TIPO = {
  deslizamiento: "Deslizamiento", inundacion: "Inundación", huaico: "Huaico", dano_vial: "Daño vial", otro: "Otro",
};
const TEXTO_PASO = {
  restringido: "Pase restringido", corte_total: "Corte total",
  si: "Se puede pasar", con_dificultad: "Pasa con dificultad", no: "No se puede pasar",
};
const CANAL = new URLSearchParams(location.search).get("c") === "wa" ? "whatsapp" : "web";

const $ = (id) => document.getElementById(id);
const estado = { foto: null, fechaHora: null, tipo: null, paso: null, fijos: [], ultimoFijo: null, vigilancia: null };

// ---------- Base local (IndexedDB) ----------
function abrirBase() {
  return new Promise((resolver, rechazar) => {
    const solicitud = indexedDB.open("reportes-vias", 1);
    solicitud.onupgradeneeded = () => solicitud.result.createObjectStore("reportes", { keyPath: "id" });
    solicitud.onsuccess = () => resolver(solicitud.result);
    solicitud.onerror = () => rechazar(solicitud.error);
  });
}

async function operar(modo, accion) {
  const db = await abrirBase();
  return new Promise((resolver, rechazar) => {
    const tx = db.transaction("reportes", modo);
    const req = accion(tx.objectStore("reportes"));
    tx.oncomplete = () => resolver(req.result);
    tx.onerror = () => rechazar(tx.error);
  });
}

const guardarReporte = (r) => operar("readwrite", (s) => s.put(r));
const leerReportes = () => operar("readonly", (s) => s.getAll());

// ---------- GPS ----------
function iniciarGps() {
  if (!("geolocation" in navigator) || !window.isSecureContext) {
    mostrarGps("Esta página necesita HTTPS para usar el GPS.", "gps-error");
    return;
  }
  if (estado.vigilancia !== null) navigator.geolocation.clearWatch(estado.vigilancia);
  if (!estado.ultimoFijo) mostrarGps("Buscando ubicación…", "gps-buscando");
  estado.vigilancia = navigator.geolocation.watchPosition(
    (pos) => {
      estado.ultimoFijo = pos;
      $("capturar").hidden = true;
      estado.fijos.push({ pos, recibido: Date.now() });
      estado.fijos = estado.fijos.filter((f) => Date.now() - f.recibido < VIGENCIA_FIJO_MS);
      const p = Math.round(pos.coords.accuracy);
      mostrarGps(`Coordenadas capturadas: ± ${p} m`, p <= PRECISION_BUENA_M ? "gps-buena" : "gps-regular");
    },
    (err) => {
      if (err.code === err.PERMISSION_DENIED) {
        estado.ultimoFijo = null;
        estado.fijos = [];
        $("capturar").hidden = false;
        mostrarGps("Activa la ubicación y da permiso a esta página para reportar.", "gps-error");
      } else if (!mejorFijo()) {
        mostrarGps("Aún sin señal de GPS. Si puedes, ponte en un lugar abierto.", "gps-buscando");
      }
    },
    { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 }
  );
}

function mostrarGps(texto, clase) {
  const el = $("estado-gps");
  el.textContent = texto;
  el.className = `gps ${clase}`;
  el.hidden = false;
}

function mejorFijo() {
  const vigentes = estado.fijos.filter((f) => Date.now() - f.recibido < VIGENCIA_FIJO_MS);
  // Con el celular quieto, el GPS puede no mandar lecturas nuevas: vale la última.
  if (!vigentes.length) return estado.ultimoFijo;
  return vigentes.reduce((a, b) => (b.pos.coords.accuracy < a.pos.coords.accuracy ? b : a)).pos;
}

$("capturar").addEventListener("click", iniciarGps);

// ---------- Foto ----------
async function reducirFoto(archivo) {
  try {
    const img = await createImageBitmap(archivo);
    const escala = Math.min(1, LADO_MAX_FOTO / Math.max(img.width, img.height));
    const lienzo = document.createElement("canvas");
    lienzo.width = Math.round(img.width * escala);
    lienzo.height = Math.round(img.height * escala);
    lienzo.getContext("2d").drawImage(img, 0, 0, lienzo.width, lienzo.height);
    return await new Promise((r) => lienzo.toBlob(r, "image/jpeg", 0.8));
  } catch {
    return archivo;
  }
}

$("foto").addEventListener("change", async (e) => {
  const archivo = e.target.files[0];
  if (!archivo) return;
  estado.fechaHora = new Date();
  estado.foto = await reducirFoto(archivo);
  const vista = $("vista-foto");
  vista.src = URL.createObjectURL(estado.foto);
  vista.hidden = false;
  $("texto-foto").textContent = "Cambiar fotografía";
});

// ---------- Botones de opción ----------
document.querySelectorAll(".opciones").forEach((grupo) => {
  grupo.addEventListener("click", (e) => {
    const boton = e.target.closest("button");
    if (!boton) return;
    grupo.querySelectorAll("button").forEach((b) => {
      b.classList.toggle("activo", b === boton);
      b.setAttribute("aria-pressed", String(b === boton));
    });
    estado[grupo.dataset.campo] = boton.dataset.valor;
  });
});

// ---------- Guardar ----------
function fechaLocalIso(d) {
  const off = -d.getTimezoneOffset();
  const dos = (n) => String(Math.floor(Math.abs(n))).padStart(2, "0");
  const signo = off >= 0 ? "+" : "-";
  const local = new Date(d.getTime() + off * 60000).toISOString().slice(0, 19);
  return `${local}${signo}${dos(off / 60)}:${dos(off % 60)}`;
}

function nuevoId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function avisar(texto, ok = false) {
  const el = $("aviso");
  el.textContent = texto;
  el.classList.toggle("ok", ok);
  el.hidden = false;
}

$("formulario").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!estado.tipo) return avisar("Marca el tipo de evento.");
  if (!estado.foto) return avisar("Agrega una fotografía.");
  const pos = mejorFijo();
  if (!pos) return avisar("Captura las coordenadas. Si no aparecen, activa la ubicación del celular.");
  if (!estado.paso) return avisar("Marca la condición de transitabilidad.");

  $("guardar").disabled = true;
  try {
    await guardarReporte({
      id: nuevoId(),
      fecha_hora: fechaLocalIso(estado.fechaHora || new Date()),
      lat: pos.coords.latitude,
      lon: pos.coords.longitude,
      precision_m: Math.round(pos.coords.accuracy * 10) / 10,
      gps_hora: fechaLocalIso(new Date(pos.timestamp)),
      tipo: estado.tipo,
      paso: estado.paso,
      canal: CANAL,
      foto: estado.foto,
      enviado: false,
      version: VERSION,
    });
    limpiarFormulario();
    avisar("Reporte guardado en este celular. En esta versión de prueba todavía no se envía a ningún lado.", true);
    await pintarLista();
  } catch (err) {
    avisar(`No se pudo guardar: ${err.message || err}`);
  } finally {
    $("guardar").disabled = false;
  }
});

function limpiarFormulario() {
  Object.assign(estado, { foto: null, fechaHora: null, tipo: null, paso: null });
  $("formulario").reset();
  $("vista-foto").hidden = true;
  $("texto-foto").textContent = "Agregar fotografía";
  document.querySelectorAll(".opciones button").forEach((b) => {
    b.classList.remove("activo");
    b.setAttribute("aria-pressed", "false");
  });
}

// ---------- Lista y exportación ----------
async function pintarLista() {
  const reportes = (await leerReportes()).sort((a, b) => b.fecha_hora.localeCompare(a.fecha_hora));
  $("total").textContent = reportes.length;
  const lista = $("lista");
  lista.innerHTML = "";
  for (const r of reportes) {
    const li = document.createElement("li");
    const img = document.createElement("img");
    img.src = URL.createObjectURL(r.foto);
    img.alt = "";
    const texto = document.createElement("div");
    const fecha = r.fecha_hora.slice(0, 16).replace("T", " ");
    texto.innerHTML = `<strong>${TEXTO_TIPO[r.tipo]}</strong> · ${TEXTO_PASO[r.paso]}<br>${fecha} · ± ${Math.round(r.precision_m)} m · `;
    const marca = document.createElement("span");
    marca.className = r.enviado ? "" : "pendiente";
    marca.textContent = r.enviado ? "Enviado" : "Guardado solo en este celular";
    texto.appendChild(marca);
    li.append(img, texto);
    lista.appendChild(li);
  }
}

$("exportar").addEventListener("click", async () => {
  const reportes = await leerReportes();
  const geojson = {
    type: "FeatureCollection",
    features: reportes.map(({ foto, lat, lon, ...props }) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [lon, lat] },
      properties: props,
    })),
  };
  const enlace = document.createElement("a");
  enlace.href = URL.createObjectURL(new Blob([JSON.stringify(geojson, null, 1)], { type: "application/geo+json" }));
  enlace.download = `reportes_${fechaLocalIso(new Date()).slice(0, 16).replace(/[-:T]/g, "")}.geojson`;
  enlace.click();
});

// ---------- Arranque ----------
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
// Si ya dio permiso antes, no hace falta que toque el botón.
if (navigator.permissions) {
  navigator.permissions.query({ name: "geolocation" }).then((p) => p.state === "granted" && iniciarGps()).catch(() => {});
}
pintarLista();
