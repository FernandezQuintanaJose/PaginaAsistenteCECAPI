// Lectura en voz alta con la voz del navegador (speechSynthesis), en español.
// Es para personas con baja visión que no usan lector de pantalla; quien usa NVDA,
// JAWS o Narrator ya escucha la página con su propio lector.
// Expone window.CecapiVoz para que otras partes (políticas del asistente) la reutilicen.
//
// v3: el texto se dice en frases cortas. Chrome y Edge cortan una frase larga a los 15 segundos más o menos,
// y llamar cancel() justo antes de speak() a veces se come la frase nueva. Por eso:
// - cada trozo tiene como máximo LARGO_MAXIMO caracteres y se corta al final de una oración o en una coma;
// - solo se llama cancel() si de verdad hay algo sonando, y entonces se espera un momento antes de hablar;
// - se guarda la frase en curso para que el navegador no la libere antes de terminar (si no, onend no llega);
// - cada lectura tiene un número; los avisos de una lectura vieja se ignoran.
(function () {
  "use strict";
  var sintesis = window.speechSynthesis;
  var LARGO_MAXIMO = 160;

  function vozEspanol() {
    if (!sintesis) return null;
    var voces = sintesis.getVoices();
    var preferidas = ["es-MX", "es-US", "es-419", "es-ES"];
    for (var i = 0; i < preferidas.length; i++) {
      for (var j = 0; j < voces.length; j++) {
        if (voces[j].lang && voces[j].lang.replace("_", "-") === preferidas[i]) return voces[j];
      }
    }
    for (var k = 0; k < voces.length; k++) {
      if (voces[k].lang && voces[k].lang.indexOf("es") === 0) return voces[k];
    }
    return null;
  }

  // Parte el texto en trozos cortos sin cortar palabras. Solo corta en un signo seguido de espacio,
  // para no partir un correo, una dirección web o un número como 3.5.
  function trozos(texto) {
    var limpio = String(texto || "").replace(/\s+/g, " ").trim();
    if (!limpio) return [];
    var frases = limpio.replace(/([.!?;:])\s+/g, "$1\n").split("\n");
    var salida = [];
    var actual = "";
    function guardar(t) { t = t.trim(); if (t) salida.push(t); }
    frases.forEach(function (frase) {
      while (frase.length > LARGO_MAXIMO) {
        var corte = frase.lastIndexOf(", ", LARGO_MAXIMO);
        if (corte < LARGO_MAXIMO / 2) corte = frase.lastIndexOf(" ", LARGO_MAXIMO);
        if (corte <= 0) corte = LARGO_MAXIMO;
        guardar(actual); actual = "";
        guardar(frase.slice(0, corte + 1));
        frase = frase.slice(corte + 1);
      }
      if (actual && (actual + " " + frase).length > LARGO_MAXIMO) { guardar(actual); actual = ""; }
      actual = actual ? actual + " " + frase : frase;
    });
    guardar(actual);
    return salida;
  }

  var turno = 0;        // sube con cada lectura nueva o al callar
  var enCurso = null;   // referencia a la frase que suena, para que no la libere el navegador

  var Voz = {
    disponible: !!sintesis,
    trozos: trozos,
    decir: function (texto, alTerminar) {
      if (!sintesis) { if (alTerminar) alTerminar(false); return; }
      var mio = ++turno;
      var partes = trozos(texto);
      var voz = vozEspanol();
      var i = 0;
      function terminar(completo) { if (mio === turno) { enCurso = null; if (alTerminar) alTerminar(completo); } }
      function siguiente() {
        if (mio !== turno) return; // otra lectura ya tomó el turno
        if (i >= partes.length) { terminar(true); return; }
        var frase = new SpeechSynthesisUtterance(partes[i++]);
        frase.lang = "es-MX";
        if (voz) frase.voice = voz;
        frase.onend = siguiente;
        frase.onerror = function (e) {
          if (mio !== turno) return;
          // Si alguien detuvo la voz, se termina; si solo falló un trozo, se sigue con el próximo.
          if (e && (e.error === "interrupted" || e.error === "canceled")) terminar(false); else siguiente();
        };
        enCurso = frase;
        sintesis.speak(frase);
      }
      if (sintesis.speaking || sintesis.pending) {
        sintesis.cancel();
        setTimeout(siguiente, 80); // cancel() no es inmediato en Chrome
      } else {
        siguiente();
      }
    },
    callar: function () { turno++; enCurso = null; if (sintesis) sintesis.cancel(); }
  };
  window.CecapiVoz = Voz;

  // --- Botones "Escuchar esta página" ---
  document.addEventListener("DOMContentLoaded", function () {
    var escuchar = document.getElementById("escuchar");
    var controles = document.getElementById("controles-lectura");
    var principal = document.getElementById("contenido");
    if (!escuchar || !principal) return;

    if (!Voz.disponible) {
      escuchar.disabled = true;
      escuchar.textContent = "Lectura en voz alta no disponible en este navegador";
      return;
    }

    var SELECTOR = "h1, h2, h3, p, li, dt, dd, caption, th, td";
    var bloques = [];
    var actual = -1;
    var leyendo = false;

    function marcar(i) {
      bloques.forEach(function (b) { b.classList.remove("leyendo"); });
      if (bloques[i]) {
        bloques[i].classList.add("leyendo");
        bloques[i].scrollIntoView({ block: "center" });
      }
    }

    function leer(i) {
      if (i >= bloques.length) { detener(); return; }
      actual = i;
      marcar(i);
      Voz.decir(bloques[i].innerText, function (completo) {
        if (completo && leyendo && actual === i) leer(i + 1);
      });
    }

    function detener() {
      leyendo = false;
      Voz.callar();
      marcar(-1);
      actual = -1;
      escuchar.setAttribute("aria-pressed", "false");
      escuchar.textContent = "Escuchar esta página";
      if (controles) controles.hidden = true;
    }

    escuchar.addEventListener("click", function () {
      if (leyendo) { detener(); return; }
      bloques = Array.prototype.slice.call(principal.querySelectorAll(SELECTOR)).filter(function (b) {
        if (b.offsetParent === null || !b.innerText.trim() || b.closest("[data-sin-lectura]")) return false;
        // Un <li> que trae dentro su título y su párrafo se leería dos veces: se leen solo sus partes.
        return !b.querySelector(SELECTOR);
      });
      // Fuera del contenido solo se leen los textos marcados con data-lectura (por ejemplo, la nota del pie).
      Array.prototype.forEach.call(document.querySelectorAll("[data-lectura]"), function (b) {
        if (!principal.contains(b) && b.offsetParent !== null && b.innerText.trim()) bloques.push(b);
      });
      leyendo = true;
      escuchar.setAttribute("aria-pressed", "true");
      escuchar.textContent = "Detener lectura";
      if (controles) controles.hidden = false;
      leer(0);
    });

    var repetir = document.getElementById("lectura-repetir");
    var siguiente = document.getElementById("lectura-siguiente");
    var detenerBoton = document.getElementById("lectura-detener");
    if (detenerBoton) detenerBoton.addEventListener("click", function () { if (leyendo) detener(); escuchar.focus(); });
    if (repetir) repetir.addEventListener("click", function () { if (leyendo) leer(Math.max(actual, 0)); });
    if (siguiente) siguiente.addEventListener("click", function () { if (leyendo) leer(actual + 1); });
    window.addEventListener("pagehide", detener);
  });
})();
