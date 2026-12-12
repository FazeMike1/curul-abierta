/* Utilidades compartidas por todos los módulos. Se carga primero. */
(() => {
  "use strict";

  /* Copiar al portapapeles en tres niveles:
     1. API moderna (requiere permiso y foco; algunos navegadores integrados la bloquean).
     2. Copiado clásico con un campo temporal dentro del mismo contenedor, para que
        funcione también dentro de un <dialog> modal.
     3. Si nada funciona, devuelve false y quien llama muestra el texto para copiarlo a mano. */
  async function copiar(texto, contenedor) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(texto);
        return true;
      }
    } catch (_) { /* se intenta el método clásico */ }
    try {
      const campo = document.createElement("textarea");
      campo.value = texto;
      campo.setAttribute("readonly", "");
      campo.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none";
      (contenedor || document.body).append(campo);
      campo.focus({ preventScroll: true });
      campo.select();
      campo.setSelectionRange(0, texto.length);
      const ok = document.execCommand("copy");
      campo.remove();
      return ok;
    } catch (_) {
      return false;
    }
  }

  /* Muestra el texto seleccionado, listo para Ctrl+C, cuando no se pudo copiar. */
  function mostrarParaCopiar(texto, junto) {
    let caja = junto.parentElement.querySelector(".copy-fallback");
    if (!caja) {
      caja = document.createElement("div");
      caja.className = "copy-fallback";
      caja.innerHTML = '<input type="text" readonly aria-label="Enlace para copiar"><span>Tu navegador no permitió copiar automáticamente. El enlace está seleccionado: cópialo con Ctrl + C.</span>';
      junto.parentElement.append(caja);
    }
    const campo = caja.querySelector("input");
    campo.value = texto;
    campo.focus();
    campo.select();
  }

  /* Botón que copia un enlace y confirma el resultado en su propia etiqueta. */
  async function copiarEnlace(boton, texto) {
    const original = boton.dataset.label || boton.textContent;
    boton.dataset.label = original;
    const ok = await copiar(texto, boton.closest("dialog") || document.body);
    if (ok) {
      boton.textContent = "✓ Enlace copiado";
      boton.classList.add("is-done");
      setTimeout(() => { boton.textContent = original; boton.classList.remove("is-done"); }, 2200);
    } else {
      mostrarParaCopiar(texto, boton);
    }
    return ok;
  }

  window.CURUL_NUCLEO = { copiar, copiarEnlace, mostrarParaCopiar };
})();
