// Prueba del panel de descargas: solo se aceptan enlaces https a GitHub Releases.
import { createRequire } from "node:module";
import { servir } from "./servidor.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const PUERTO = 8094;
const SITIO = `http://localhost:${PUERTO}/descargas.html`;

let fallas = 0;
const revisar = (ok, d) => { console.log(`${ok ? "bien " : "FALLA"} ${d}`); if (!ok) fallas++; };

const servidor = await servir(PUERTO);
const navegador = await chromium.launch();

async function abrir(apps) {
  const pagina = await (await navegador.newContext()).newPage();
  await pagina.route("**/datos/descargas.v1.json", (r) => r.fulfill({ json: { apps } }));
  await pagina.goto(SITIO, { waitUntil: "networkidle" });
  return pagina;
}
const app = (id, url) => ({ id, plataforma: id === "android" ? "Android" : "Windows", nombre: "App " + id, requisitos: "x", version: "1.0.0", archivo: "app." + (id === "android" ? "apk" : "exe"), url, tamanoBytes: 5242880, sha256: "ab".repeat(32) });

let p = await abrir([
  app("android", "https://github.com/FernandezQuintanaJose/EstadiasAppMobil/releases/download/v1.0.0/app.apk"),
  app("windows", "https://ejemplo.com/app.exe")
]);
revisar((await p.locator("a.boton-principal").count()) === 1, "solo se muestra el enlace de GitHub Releases");
revisar((await p.textContent("#lista-descargas")).includes("Todavía no hay una versión publicada para Windows"), "un enlace a otro sitio se trata como sin versión");
revisar((await p.textContent("#lista-descargas")).includes("5 MB") && (await p.textContent("#lista-descargas")).includes("abab"), "se ven tamaño y suma SHA-256");
revisar((await p.textContent("main")).includes("No están en Google Play ni en la Microsoft Store"), "el texto aclara que no están en las tiendas");

p = await abrir([app("windows", "http://github.com/x/y/releases/download/v1/app.exe"), app("android", "https://github.com/x/y/archive/main.zip")]);
revisar((await p.locator("a.boton-principal").count()) === 0, "http o rutas fuera de releases se descartan");

p = await abrir([app("windows", "https://github.com/otro-dueno/WindowsCECAPI/releases/download/v1/app.exe"), app("android", "https://github.com/FernandezQuintanaJose/OtroRepo/releases/download/v1/app.apk")]);
revisar((await p.locator("a.boton-principal").count()) === 0, "un repositorio que no es de CECAPI se descarta aunque sea de releases");

p = await abrir([app("windows", "https://usuario:clave@github.com/FernandezQuintanaJose/WindowsCECAPI/releases/download/v1/app.exe"), app("android", "https://github.com.evil.com/FernandezQuintanaJose/EstadiasAppMobil/releases/x")]);
revisar((await p.locator("a.boton-principal").count()) === 0, "enlaces con usuario y contraseña o con dominio parecido se descartan");

// --- Sin versión escrita en el JSON: la página pregunta a GitHub cuál es la última publicada ---
const vacias = [
  { id: "android", plataforma: "Android", nombre: "App ALIA para Android (APK)", requisitos: "Android 8.0", version: null, archivo: null, url: null, tamanoBytes: null, sha256: null },
  { id: "windows", plataforma: "Windows", nombre: "App ALIA para Windows (.exe)", requisitos: "Windows 10", version: null, archivo: null, url: null, tamanoBytes: null, sha256: null }
];
const HASH = "a".repeat(64);
const base = "https://github.com/FernandezQuintanaJose";
async function abrirVivo(respuestas) {
  const contexto = await navegador.newContext();
  const pagina = await contexto.newPage();
  const consultadas = [];
  await pagina.route("**/datos/descargas.v1.json", (r) => r.fulfill({ json: { apps: vacias } }));
  await pagina.route("https://api.github.com/**", (r) => {
    consultadas.push(r.request().url());
    const origen = r.request().url().includes("EstadiasAppMobil") ? "android" : "windows";
    const dada = respuestas[origen];
    if (dada === "caida") return r.abort();
    return r.fulfill({ status: dada.status, json: dada.json, headers: { "Access-Control-Allow-Origin": "*" } });
  });
  await pagina.goto(SITIO, { waitUntil: "networkidle" });
  await pagina.waitForTimeout(300);
  return { pagina, consultadas };
}
const release = (repo, archivo, extra = {}) => ({ status: 200, json: [{ tag_name: "v1.0.0", assets: [
  { name: archivo, size: 5 * 1048576, digest: "sha256:" + HASH, browser_download_url: `${base}/${repo}/releases/download/v1.0.0/${archivo}` },
  { name: archivo + ".sha256", size: 100, browser_download_url: `${base}/${repo}/releases/download/v1.0.0/${archivo}.sha256` } ], ...extra }] });

let v = await abrirVivo({ android: release("EstadiasAppMobil", "ALIA-v1.0.0.apk"), windows: release("WindowsCECAPI", "ALIA-1.0.0.exe") });
let texto = await v.pagina.textContent("#lista-descargas");
revisar((await v.pagina.locator("a.boton-principal").count()) === 2, "con versión publicada en GitHub, aparecen los dos enlaces de descarga");
revisar(texto.includes("v1.0.0") && texto.includes("5 MB") && texto.includes(HASH), "se ven versión, tamaño y SHA-256 que informa GitHub");
revisar((await v.pagina.locator("a.boton-principal").first().getAttribute("href")).startsWith(base + "/EstadiasAppMobil/releases/download/"), "el enlace de Android apunta a GitHub Releases");
revisar(v.consultadas.length === 2 && v.consultadas.every((u) => u.startsWith("https://api.github.com/repos/FernandezQuintanaJose/") && u.includes("/releases?per_page=")), "solo consulta la última versión de los dos repositorios de CECAPI");

v = await abrirVivo({ android: { status: 404, json: {} }, windows: { status: 404, json: {} } });
texto = await v.pagina.textContent("#lista-descargas");
revisar((await v.pagina.locator("a.boton-principal").count()) === 0 && texto.includes("Todavía no hay una versión publicada para Android") && texto.includes("Todavía no hay una versión publicada para Windows"), "sin releases dice que todavía no hay versión");

v = await abrirVivo({ android: "caida", windows: { status: 403, json: {} } });
texto = await v.pagina.textContent("#lista-descargas");
revisar(texto.includes("No se pudo consultar la última versión de Android") && texto.includes("No se pudo consultar la última versión de Windows"), "si GitHub no responde, lo avisa y no dice que no hay versión");
revisar((await v.pagina.locator('a[href="https://github.com/FernandezQuintanaJose/EstadiasAppMobil/releases"]').count()) === 1, "ofrece abrir la lista de versiones en GitHub");

v = await abrirVivo({ android: release("EstadiasAppMobil", "ALIA.apk", { assets: [{ name: "ALIA.apk", size: 1, browser_download_url: "https://ejemplo.com/ALIA.apk" }] }), windows: { status: 200, json: [{ tag_name: "v1", assets: [{ name: "solo-notas.txt", size: 1, browser_download_url: `${base}/WindowsCECAPI/releases/download/v1/solo-notas.txt` }] }] } });
revisar((await v.pagina.locator("a.boton-principal").count()) === 0, "un archivo fuera de GitHub Releases o que no es el instalador se descarta");

v = await abrirVivo({ android: { status: 200, json: [{ tag_name: "v2", assets: [{ name: "ALIA-v2.apk", size: 2097152, browser_download_url: `${base}/EstadiasAppMobil/releases/download/v2/ALIA-v2.apk` }, { name: "ALIA-v2.apk.sha256", size: 90, browser_download_url: `${base}/EstadiasAppMobil/releases/download/v2/ALIA-v2.apk.sha256` }] }] }, windows: { status: 404, json: {} } });
texto = await v.pagina.textContent("#lista-descargas");
revisar(texto.includes("ALIA-v2.apk.sha256") && texto.includes("sin dato"), "sin suma en la respuesta de GitHub, remite al archivo .sha256 de la misma versión");


v = await abrirVivo({ android: { status: 200, json: [
  { tag_name: "v1.0-motor-de-descripcion", assets: [{ name: "SHA256SUMS", size: 372, browser_download_url: `${base}/EstadiasAppMobil/releases/download/v1.0-motor-de-descripcion/SHA256SUMS` }] },
  { tag_name: "borrador", draft: true, assets: [{ name: "ALIA-borrador.apk", size: 1, browser_download_url: `${base}/EstadiasAppMobil/releases/download/borrador/ALIA-borrador.apk` }] },
  { tag_name: "app-v1.0.0", assets: [{ name: "ALIA-app-v1.0.0-prueba.apk", size: 3145728, digest: "sha256:" + HASH, browser_download_url: `${base}/EstadiasAppMobil/releases/download/app-v1.0.0/ALIA-app-v1.0.0-prueba.apk` }] }] }, windows: { status: 404, json: {} } });
texto = await v.pagina.textContent("#lista-descargas");
revisar(texto.includes("app-v1.0.0") && texto.includes("3 MB") && !texto.includes("borrador"), "salta el release del motor y los borradores y muestra el que trae el instalador");

await navegador.close();
servidor.close();
process.exit(fallas ? 1 : 0);
