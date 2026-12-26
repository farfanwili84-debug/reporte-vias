"use strict";

const VERSION = "prototipo-0.5";
const PRECISION_BUENA_M = 20;
const VIGENCIA_FIJO_MS = 60000;
const LADO_MAX_FOTO = 1600;
const REINTENTO_MS = 30000;
// En la computadora se envía a un servidor de prueba, para no mezclar pruebas con reportes reales.
const ENVIO = location.hostname === "localhost"
  ? "http://localhost:8791"
  : "https://lxwnqykzloinhropjotk.supabase.co/functions/v1/recibir-reporte";

// "si", "con_dificultad" y "no" son de la versión 0.2: siguen aquí para mostrar reportes ya guardados.
const TEXTO_TIPO = {
  deslizamiento: "Deslizamiento", inundacion: "Inundación", huaico: "Huaico", dano_vial: "Daño vial", otro: "Otro",
};
const TEXTO_PASO = {
  restringido: "Pase restringido", corte_total: "Corte total",
  si: "Se puede pasar", con_dificultad: "Pasa con dificultad", no: "No se puede pasar",
};
const consulta = new URLSearchParams(location.search);
const CANAL = consulta.get("c") === "wa" ? "whatsapp" : "web";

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
        mostrarGps("Active la ubicación y dé permiso a esta página para reportar.", "gps-error");
      } else if (!mejorFijo()) {
        mostrarGps("Aún sin señal de GPS. Si puede, ubíquese en un lugar abierto.", "gps-buscando");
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
  const img = await createImageBitmap(archivo);
  const escala = Math.min(1, LADO_MAX_FOTO / Math.max(img.width, img.height));
  const lienzo = document.createElement("canvas");
  lienzo.width = Math.round(img.width * escala);
  lienzo.height = Math.round(img.height * escala);
  lienzo.getContext("2d").drawImage(img, 0, 0, lienzo.width, lienzo.height);
  const foto = await new Promise((r) => lienzo.toBlob(r, "image/jpeg", 0.8));
  if (!foto) throw new Error("sin imagen");
  return foto;
}

function pintarBotonFoto(hayFoto) {
  $("texto-foto").textContent = hayFoto ? "Cambiar fotografía" : "Tomar fotografía";
  $("ayuda-foto").hidden = hayFoto;
  $("foto").parentElement.classList.toggle("cambiar", hayFoto);
}

$("foto").addEventListener("change", async (e) => {
  const archivo = e.target.files[0];
  if (!archivo) return;
  const tomada = new Date();
  try {
    estado.foto = await reducirFoto(archivo);
  } catch {
    return avisar("No se pudo leer la fotografía. Tómela otra vez.");
  }
  estado.fechaHora = tomada;
  const vista = $("vista-foto");
  vista.src = URL.createObjectURL(estado.foto);
  vista.hidden = false;
  pintarBotonFoto(true);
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
    if (grupo.dataset.campo === "tipo") {
      $("caja-otro").hidden = estado.tipo !== "otro";
      if (estado.tipo === "otro") $("otro").focus();
    }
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
  const h = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function avisar(texto, ok = false) {
  const el = $("aviso");
  el.textContent = texto;
  el.classList.toggle("ok", ok);
  el.hidden = false;
}

// Al corregir lo que faltaba, el aviso anterior ya no aplica.
["input", "change", "click"].forEach((evento) => {
  $("formulario").addEventListener(evento, (e) => {
    if (!$("guardar").contains(e.target)) $("aviso").hidden = true;
  });
});

$("formulario").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!estado.tipo) return avisar("Marque el tipo de evento.");
  const detalle = estado.tipo === "otro" ? $("otro").value.trim() : null;
  if (detalle === "") return avisar("Escriba qué ocurrió.");
  if (!estado.foto) return avisar("Tome una fotografía.");
  const pos = mejorFijo();
  if (!pos) return avisar("Capture las coordenadas. Si no aparecen, active la ubicación del celular.");
  if (!estado.paso) return avisar("Marque la condición de transitabilidad.");

  $("guardar").disabled = true;
  try {
    const id = nuevoId();
    await guardarReporte({
      id,
      fecha_hora: fechaLocalIso(estado.fechaHora || new Date()),
      lat: pos.coords.latitude,
      lon: pos.coords.longitude,
      precision_m: Math.round(pos.coords.accuracy * 10) / 10,
      gps_hora: fechaLocalIso(new Date(pos.timestamp)),
      tipo: estado.tipo,
      tipo_detalle: detalle,
      paso: estado.paso,
      canal: CANAL,
      foto: estado.foto,
      enviado: false,
      pendiente: true,
      version: VERSION,
    });
    limpiarFormulario();
    avisar("Enviando reporte…", true);
    const { codigo, error } = await enviarPendientes(id);
    if (codigo) avisar(`Reporte registrado correctamente. Código: ${codigo}`, true);
    else if (error) avisar(`No se pudo registrar el reporte: ${error}.`);
    else avisar("Todavía no se pudo enviar. El reporte quedó guardado y se enviará solo cuando esta página esté abierta y haya internet.", true);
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
  $("caja-otro").hidden = true;
  pintarBotonFoto(false);
  document.querySelectorAll(".opciones button").forEach((b) => {
    b.classList.remove("activo");
    b.setAttribute("aria-pressed", "false");
  });
}

// ---------- Envío ----------
async function enviarReporte(r) {
  const { foto, enviado, pendiente, ...datos } = r;
  const cuerpo = new FormData();
  cuerpo.append("datos", JSON.stringify(datos));
  cuerpo.append("foto", foto, `${r.id}.jpg`);
  const resp = await fetch(ENVIO, { method: "POST", body: cuerpo, signal: AbortSignal.timeout(60000) });
  const { codigo, error } = await resp.json();
  if (resp.ok && codigo) return { enviado: true, pendiente: false, codigo };
  // Con un dato rechazado no sirve reintentar; en los demás casos (saturación, falla del servidor) sí.
  if (resp.status === 400 || resp.status === 413) return { pendiente: false, error };
  throw new Error(error);
}

let cola = Promise.resolve();
let quedan = 0;
// Envía de uno en uno, del más antiguo al más nuevo. Devuelve el resultado del reporte pedido.
function enviarPendientes(id) {
  cola = cola.catch(() => {}).then(async () => {
    let resultado = {};
    const porEnviar = (await leerReportes()).filter((r) => r.pendiente).sort((a, b) => a.fecha_hora.localeCompare(b.fecha_hora));
    const atrasados = [];
    quedan = porEnviar.length;
    try {
      for (const r of porEnviar) {
        const cambio = await enviarReporte(r);
        await guardarReporte({ ...r, ...cambio });
        quedan--;
        if (r.id === id) resultado = cambio;
        else if (cambio.codigo) atrasados.push(cambio.codigo);
      }
    } catch {
      // Sin conexión o servidor ocupado: quedan pendientes para el próximo intento.
    }
    const el = $("pendientes");
    if (quedan) {
      el.textContent = `${quedan === 1 ? "Hay 1 reporte" : `Hay ${quedan} reportes`} por enviar. Mantenga esta página abierta.`;
    } else if (atrasados.length) {
      el.textContent = `Ya se envió lo que estaba pendiente. Código: ${atrasados.join(", ")}`;
      if (!id) $("aviso").hidden = true;
    }
    el.className = `gps ${quedan ? "gps-regular" : "gps-buena"}`;
    el.hidden = !quedan && !atrasados.length;
    if (consulta.has("equipo")) await pintarLista();
    return resultado;
  });
  return cola;
}

window.addEventListener("online", () => enviarPendientes());
setInterval(() => quedan && enviarPendientes(), REINTENTO_MS);

// ---------- Lista y exportación (solo para el equipo: se abre con ?equipo) ----------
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
    const tipo = document.createElement("strong");
    tipo.textContent = r.tipo_detalle ? `Otro: ${r.tipo_detalle}` : TEXTO_TIPO[r.tipo];
    texto.append(tipo, ` · ${TEXTO_PASO[r.paso]}`, document.createElement("br"), `${fecha} · ± ${Math.round(r.precision_m)} m · `);
    const marca = document.createElement("span");
    marca.className = r.enviado ? "" : "pendiente";
    marca.textContent = r.enviado ? `Enviado: ${r.codigo}` : r.pendiente ? "Por enviar" : "Guardado solo en este celular";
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
if (consulta.has("equipo")) {
  $("equipo").hidden = false;
}
enviarPendientes();
