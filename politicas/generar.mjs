// Copia el texto de politicas/politicas.json (la fuente única) a las tres copias que lo usan:
//   - politicas.html de esta página (index.html lo lee de ahí),
//   - Politicas.kt de la app de Android (EstadiasAppMobil),
//   - Politicas.kt de la app de Windows (WindowsCECAPI).
// Solo reescribe lo que está entre las marcas "politicas:inicio" y "politicas:fin"; el resto del archivo no se toca.
//
// Uso, desde la carpeta de esta página:
//   node politicas/generar.mjs                       escribe las copias que encuentre
//   node politicas/generar.mjs --revisar             no escribe; falla si alguna copia no coincide
//   node politicas/generar.mjs --android RUTA --windows RUTA
// Si no se dan rutas, busca las apps en carpetas hermanas (EstadiasAppMobil y WindowsCECAPI).

import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PLATAFORMAS = ["web", "android", "windows"];
const SECCIONES = ["terminos", "privacidad"];
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

const args = process.argv.slice(2);
const revisar = args.includes("--revisar");
const opcion = (nombre) => { const i = args.indexOf(nombre); return i >= 0 ? args[i + 1] : null; };

const fuente = JSON.parse(readFileSync(join(raiz, "politicas", "politicas.json"), "utf8"));
validar(fuente);

/** Las partes tal como se ven en una plataforma: sin los párrafos que no le tocan. */
function partesPara(plataforma) {
  return fuente.partes.map((p) => ({
    titulo: p.titulo,
    seccion: p.seccion,
    parrafos: p.parrafos
      .map((x) => (typeof x === "string" ? x : x[plataforma]))
      .filter((x) => typeof x === "string"),
  }));
}

function validar(f) {
  const error = (m) => { throw new Error("politicas.json: " + m); };
  if (!/^\S+$/.test(f.version || "")) error("falta version");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.actualizacion || "")) error("actualizacion debe ser AAAA-MM-DD");
  if (!Array.isArray(f.partes) || !f.partes.length) error("faltan partes");
  for (const p of f.partes) {
    if (!p.titulo) error("una parte no tiene titulo");
    if (!SECCIONES.includes(p.seccion)) error(`"${p.titulo}": seccion debe ser terminos o privacidad`);
    for (const x of p.parrafos || []) {
      if (typeof x === "string") continue;
      const claves = Object.keys(x);
      if (!claves.length || claves.some((c) => !PLATAFORMAS.includes(c))) error(`"${p.titulo}": plataforma desconocida en ${JSON.stringify(x)}`);
    }
  }
  for (const pl of PLATAFORMAS) {
    const partes = partesPara(pl);
    if (partes.some((p) => !p.parrafos.length)) error(`una parte se queda sin texto en ${pl}`);
    for (const s of SECCIONES) if (!partes.some((p) => p.seccion === s)) error(`no hay partes de ${s}`);
  }
}

// ---------- Página ----------
const html = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function bloqueWeb() {
  const [a, m, d] = fuente.actualizacion.split("-").map(Number);
  const l = [
    `      <p data-sin-lectura>Última actualización: ${d} de ${MESES[m - 1]} de ${a}.</p>`,
    "",
    "      <!-- Cada <section class=\"parte-politica\"> es una parte que el asistente lee por separado. -->",
    `      <article id="texto-politicas" data-version="${html(fuente.version)}">`,
  ];
  partesPara("web").forEach((p, i) => {
    if (i) l.push("");
    l.push(`        <section class="parte-politica" data-seccion="${p.seccion}">`);
    l.push(`          <h2>${html(p.titulo)}</h2>`);
    for (const t of p.parrafos) l.push(`          <p>${html(t)}</p>`);
    l.push("        </section>");
  });
  l.push("      </article>");
  return { general: l };
}

// ---------- Apps (Kotlin) ----------
const kt = (t) => '"' + t.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\$/g, "\\$") + '"';

function bloquesKotlin(plataforma) {
  const partes = partesPara(plataforma);
  const l = ["    val partes: List<ParteDePolitica> = listOf("];
  for (const p of partes) {
    l.push("        ParteDePolitica(", `            ${kt(p.titulo)},`);
    if (p.parrafos.length === 1) {
      l.push(`            listOf(${kt(p.parrafos[0])}),`);
    } else {
      l.push("            listOf(");
      for (const t of p.parrafos) l.push(`                ${kt(t)},`);
      l.push("            ),");
    }
    l.push("        ),");
  }
  l.push("    )", "");
  const terminos = partes.filter((p) => p.seccion === "terminos").map((p) => kt(p.titulo));
  l.push(`    private val titulosDeTerminos = setOf(${terminos.join(", ")})`);
  return { version: [`    const val VERSION = ${kt(fuente.version)}`], partes: l };
}

// ---------- Escribir o revisar ----------
function aplicar(archivo, bloques) {
  const original = readFileSync(archivo, "utf8");
  const lineas = original.split("\n");
  for (const [nombre, contenido] of Object.entries(bloques)) {
    const inicio = lineas.findIndex((x) => x.includes(`politicas:inicio ${nombre}`));
    const fin = lineas.findIndex((x) => x.includes(`politicas:fin ${nombre}`));
    if (inicio < 0 || fin < inicio) throw new Error(`${archivo}: faltan las marcas politicas:inicio/fin ${nombre}`);
    lineas.splice(inicio + 1, fin - inicio - 1, ...contenido);
  }
  const nuevo = lineas.join("\n");
  if (nuevo === original) { console.log(`Al día: ${archivo}`); return true; }
  if (revisar) { console.error(`NO COINCIDE: ${archivo}`); return false; }
  writeFileSync(archivo, nuevo);
  console.log(`Escrito: ${archivo}`);
  return true;
}

function buscarApp(opcionRuta, nombres, relativo) {
  const candidatas = [];
  if (opcionRuta) candidatas.push(resolve(opcionRuta));
  else {
    const padre = resolve(raiz, "..");
    for (const n of readdirSync(padre)) if (nombres.includes(n.toLowerCase())) candidatas.push(join(padre, n));
  }
  for (const c of candidatas) if (existsSync(join(c, relativo))) return join(c, relativo);
  if (opcionRuta) throw new Error(`No encuentro ${relativo} en ${opcionRuta}`);
  return null;
}

let bien = aplicar(join(raiz, "politicas.html"), bloqueWeb());
const apps = [
  ["android", buscarApp(opcion("--android"), ["estadiasappmobil"], "app/src/main/java/com/cecapi/app/core/politicas/Politicas.kt")],
  ["windows", buscarApp(opcion("--windows"), ["windowscecapi"], "src/main/kotlin/mx/cecapi/escritorio/Politicas.kt")],
];
for (const [plataforma, archivo] of apps) {
  if (!archivo) { console.log(`Sin la app de ${plataforma} junto a esta carpeta: no se revisó.`); continue; }
  bien = aplicar(archivo, bloquesKotlin(plataforma)) && bien;
}
if (!bien) { console.error("Corre: node politicas/generar.mjs"); process.exit(1); }
