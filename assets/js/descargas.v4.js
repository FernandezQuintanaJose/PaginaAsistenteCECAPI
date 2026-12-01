// Panel de descargas. Lee datos/descargas.v1.json. Si una app no tiene versión escrita ahí, consulta la última
// versión publicada en GitHub Releases (api.github.com, solo lectura y sin clave), para que la página muestre el
// archivo en cuanto exista un release, sin editar nada a mano. Todo se inserta como texto, nunca como HTML.
(function () {
  "use strict";

  function tamano(bytes) {
    if (!bytes) return "sin dato";
    return (bytes / 1048576).toLocaleString("es-MX", { maximumFractionDigits: 1 }) + " MB";
  }

  function elemento(etiqueta, texto, clase) {
    var el = document.createElement(etiqueta);
    if (texto) el.textContent = texto;
    if (clase) el.className = clase;
    return el;
  }

  // Solo se aceptan enlaces a las versiones publicadas de los repositorios de CECAPI en GitHub Releases.
  // Si los repositorios cambian de dueño, cambiar aquí el nombre.
  var DUENO = "FernandezQuintanaJose";
  var REPOS = ["EstadiasAppMobil", "WindowsCECAPI"];

  function seguro(url) {
    try {
      var u = new URL(url);
      var partes = u.pathname.split("/");
      return u.protocol === "https:" && u.hostname === "github.com" && u.username === "" && u.password === "" &&
        partes[1] === DUENO && REPOS.indexOf(partes[2]) !== -1 && partes[3] === "releases";
    } catch (e) { return false; }
  }

  // Repositorio donde se publica cada app y extensión de su instalador.
  var ORIGEN = {
    android: { repo: "EstadiasAppMobil", extension: ".apk" },
    windows: { repo: "WindowsCECAPI", extension: ".exe" }
  };

  function pagina(repo) {
    return "https://github.com/" + DUENO + "/" + repo + "/releases";
  }

  // Convierte la respuesta de releases/latest en los datos de la tarjeta; null si no trae el instalador esperado.
  function desdeRelease(app, release) {
    var origen = ORIGEN[app.id];
    if (!origen || !release || !release.tag_name || !Array.isArray(release.assets)) return null;
    var archivo = null;
    var sumas = {};
    release.assets.forEach(function (a) {
      if (!a || typeof a.name !== "string") return;
      if (a.name.slice(-origen.extension.length).toLowerCase() === origen.extension) archivo = archivo || a;
      if (a.name.slice(-7).toLowerCase() === ".sha256") sumas[a.name.slice(0, -7)] = a;
    });
    if (!archivo || !seguro(archivo.browser_download_url)) return null;
    var digest = typeof archivo.digest === "string" && /^sha256:[0-9a-f]{64}$/i.test(archivo.digest) ? archivo.digest.slice(7).toLowerCase() : null;
    var conSuma = sumas[archivo.name];
    return {
      id: app.id, plataforma: app.plataforma, nombre: app.nombre, requisitos: app.requisitos,
      version: release.tag_name, archivo: archivo.name, url: archivo.browser_download_url,
      tamanoBytes: archivo.size, sha256: digest,
      sumaUrl: conSuma && seguro(conSuma.browser_download_url) ? conSuma.browser_download_url : null
    };
  }

  // Última versión publicada de la app que trae su instalador (el repositorio de Android también tiene un release con
  // el motor de descripción, que no es una versión de la app). Resuelve con los datos de la tarjeta, o con null si no hay
  // ninguna. Rechaza si GitHub no responde (sin internet, límite de consultas), para avisarlo aparte.
  function consultarUltima(app) {
    var origen = ORIGEN[app.id];
    if (!origen) return Promise.resolve(null);
    var direccion = "https://api.github.com/repos/" + DUENO + "/" + origen.repo + "/releases?per_page=10";
    return fetch(direccion, { headers: { Accept: "application/vnd.github+json" } }).then(function (res) {
      if (res.status === 404) return null;
      if (!res.ok) throw new Error("github " + res.status);
      return res.json().then(function (lista) {
        if (!Array.isArray(lista)) return null;
        for (var i = 0; i < lista.length; i++) {
          if (!lista[i] || lista[i].draft || lista[i].prerelease) continue;
          var tarjeta = desdeRelease(app, lista[i]);
          if (tarjeta) return tarjeta;
        }
        return null;
      });
    });
  }

  function tarjeta(app) {
    var seccion = elemento("section", null, "descarga");
    seccion.setAttribute("aria-labelledby", "titulo-" + app.id);
    var titulo = elemento("h2", app.plataforma);
    titulo.id = "titulo-" + app.id;
    seccion.appendChild(titulo);

    if (!app.version || !app.url || !seguro(app.url)) {
      seccion.appendChild(elemento("p", app.noDisponible
        ? "No se pudo consultar la última versión de " + app.plataforma + " en este momento. Revisa tu conexión, recarga la página o abre la lista de versiones."
        : "Todavía no hay una versión publicada para " + app.plataforma + "."));
      if (app.requisitos) seccion.appendChild(elemento("p", "Requisitos: " + app.requisitos));
      if (app.noDisponible && ORIGEN[app.id]) {
        var lista = elemento("a", "Ver las versiones de " + app.plataforma + " en GitHub", "boton");
        lista.href = pagina(ORIGEN[app.id].repo);
        var q = elemento("p");
        q.appendChild(lista);
        seccion.appendChild(q);
      }
      return seccion;
    }

    var datos = elemento("dl", null, "datos");
    [["Versión", app.version], ["Tamaño", tamano(app.tamanoBytes)], ["Requisitos", app.requisitos],
     ["Archivo", app.archivo], ["SHA-256", app.sha256 || "sin dato"]].forEach(function (par) {
      if (!par[1]) return;
      datos.appendChild(elemento("dt", par[0]));
      datos.appendChild(elemento("dd", par[1], par[0] === "SHA-256" ? "suma" : null));
    });
    seccion.appendChild(datos);
    if (!app.sha256 && app.sumaUrl) {
      var pSuma = elemento("p", "La suma SHA-256 está en el archivo ");
      var enlaceSuma = elemento("a", app.archivo + ".sha256");
      enlaceSuma.href = app.sumaUrl;
      pSuma.appendChild(enlaceSuma);
      pSuma.appendChild(document.createTextNode(" de la misma versión. Compárala con la del archivo que bajes antes de instalar."));
      seccion.appendChild(pSuma);
    }

    var enlace = elemento("a", "Descargar " + app.nombre + ", versión " + app.version + " (" + tamano(app.tamanoBytes) + ")", "boton boton-principal");
    enlace.href = app.url;
    var p = elemento("p");
    p.appendChild(enlace);
    seccion.appendChild(p);
    return seccion;
  }

  document.addEventListener("DOMContentLoaded", function () {
    var lista = document.getElementById("lista-descargas");
    fetch("datos/descargas.v1.json", { cache: "no-cache" })
      .then(function (res) { if (!res.ok) throw new Error(); return res.json(); })
      .then(function (datos) {
        lista.textContent = "";
        var tarjetas = datos.apps.map(function (app) {
          var contenedor = document.createElement("div");
          lista.appendChild(contenedor);
          contenedor.appendChild(tarjeta(app));
          // Sin versión escrita en el JSON: se pregunta a GitHub cuál es la última publicada.
          if (!app.version && !app.url && ORIGEN[app.id]) {
            return consultarUltima(app).then(function (viva) {
              if (viva) { contenedor.textContent = ""; contenedor.appendChild(tarjeta(viva)); }
            }).catch(function () {
              var copia = {}; Object.keys(app).forEach(function (k) { copia[k] = app[k]; });
              copia.noDisponible = true;
              contenedor.textContent = "";
              contenedor.appendChild(tarjeta(copia));
            });
          }
          return Promise.resolve();
        });
        return Promise.all(tarjetas);
      })
      .catch(function () {
        lista.textContent = "";
        lista.appendChild(elemento("p", "No se pudo cargar la lista de descargas. Revisa tu conexión y recarga la página."));
      });
  });
})();
