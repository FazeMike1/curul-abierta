# Curul Abierta: auditoría técnica y rediseño

Fecha: 11 de diciembre de 2026. Alcance: todo `dist/` (HTML, 26 JS, 11 CSS, datos) y `scripts/` (13 módulos Python).

## 1. Resultado medido

| Métrica | Antes | Después |
|---|---|---|
| Descarga inicial al abrir la portada (hosting estático) | **13,27 MB**, 50 peticiones | **1,26 MB**, 41 peticiones (−90 %) |
| `coverage.js` (directorio, asistencias y votos) | 4,75 MB (240 KB gzip) | 0,58 MB (37 KB gzip), mismo objeto en el navegador |
| Capas CSS que se sobreescriben entre sí | `styles.css` (oscuro) + `tema.css` + `uniforme.css` (con `!important`) + `navegacion.css` | `styles.css` convertido a tokens + una sola capa `diseno.css` |
| Fuentes externas | Google Fonts (petición a terceros en cada visita) | Schibsted Grotesk alojada en `dist/fonts/` (47 KB) |
| Errores de JavaScript en las 16 vistas | 0 | 0 (verificado en escritorio 1440 px y móvil 390 px, sin desbordamiento horizontal) |

## 2. Hallazgos críticos

### 2.1 El sitio publicado no es autosostenible (prioridad máxima)
`.openai/hosting.json` publica `dist/` como sitio **estático**, pero 8 rutas que el frontend consulta (`/api/curul/costos`, `/api/curul/historial`, `/api/curul/proyectos/*`, `/api/curul/territorio/*`, `/api/curul/comparar/*`, `/api/curul/asistencia/camara`) solo existen en `scripts/serve-curul.py`, que corre en tu equipo. En producción todas esas peticiones fallan y cada sección muestra su copia de respaldo. Además, `historial_auto.py` abre un Chrome sin interfaz contra `127.0.0.1:8765` para que el JavaScript del sitio descargue datos y los devuelva al servidor: la ingesta depende de un navegador y de que tu PC esté encendido.

**Recomendación:** separar la ingesta de la presentación.
1. Un trabajo programado (GitHub Actions con `cron`, o un cron en `svr` propio) ejecuta los scripts de Python (`build-contracts.py`, `curul_pte.py`, `votos_camara.py`, `curul_asistencia.py`, `territorio.py`…), escribe JSON versionados en `dist/data/` con su fecha de corte y despliega.
2. El frontend pasa a ser de solo lectura: lee esos JSON y, cuando una fuente oficial permite CORS (Senado, datos.gov.co), refresca en vivo como hoy.
3. El historial se calcula comparando el JSON nuevo con el anterior en el propio trabajo programado (un diff), no desde el navegador.
4. Requisito previo: `build-coverage.py` hoy necesita documentos descargados a mano (`senado.html`, `asistencias.xlsx`, `acta-17.pdf`…). Hay que automatizar esas descargas para cerrar el ciclo.

### 2.2 Cada visita descargaba 4,5 MB de datos que no veía (corregido)
`captura-historial.js` disparaba `curul:historial-capturar` 1,5 s después de cargar cualquier página. Eso hacía que `contracts.js` bajara `contracts-data.json` (4,1 MB), que `obras.js` bajara obras y que costos e inversión consultaran sus fuentes, aunque la persona solo mirara la portada. En hosting estático, además, los `POST` al historial fallaban.
**Cambio:** la captura ahora sondea una vez `/api/curul/historial`; si no responde (hosting estático) no hace nada. En local con `serve-curul.py` sigue funcionando igual.

### 2.3 Texto invisible por el tema oscuro heredado (corregido)
`styles.css` estaba escrito en oscuro y `tema.css`/`uniforme.css` lo pintaban en claro a medias, con reglas `!important` de alta especificidad. Resultado visible: valores de "Presupuesto por cámara" y de cada contrato en blanco sobre blanco, tarjetas de inversión en azul marino dentro de una página clara, botón "Ver fuente oficial" azul sobre negro.
**Cambio:** `styles.css` se convirtió de forma automática a tokens (`var(--surface)`, `var(--ink)`…) clasificando cada color por propiedad y luminancia, y se respetaron las "islas" que ya eran claras. Las capas `tema.css`, `uniforme.css` y `navegacion.css` dejaron de cargarse.

### 2.4 El historial acepta datos de cualquier cliente (riesgo medio)
`POST /api/curul/historial` valida `Origin` y `Content-Type`, pero ambos encabezados los fija cualquier cliente (`curl -H "Origin: http://127.0.0.1:8765"`). Mientras el servidor escuche solo en `127.0.0.1` el riesgo es local; si algún día se expone, cualquiera podría escribir versiones falsas en el historial. La solución de 2.1 (ingesta en el servidor) elimina este punto de entrada.

## 3. Rendimiento

**Aplicado**
- `coverage.js` con diccionario de textos (`scripts/coverage_pack.py`): las URL, títulos y estados repetidos miles de veces se guardan una vez. `build-coverage.py` ya genera este formato. Se verificó que el objeto decodificado es idéntico al original.
- Geometrías del mapa (2,8 MB) solo al abrir la vista Mapa (antes, en cada visita).
- Datos de obras (≈680 KB) solo al abrir Obras, Inversión o Mapa.
- Foto del Capitolio solo en la vista "Acerca".
- Fuente propia con `preload`; se elimina la conexión a Google Fonts.

**Pendiente (por impacto)**
1. `contracts-data.json` pesa 4,1 MB: partir por cámara y mes, o empaquetarlo con el mismo método de diccionario (los proveedores y objetos se repiten mucho).
2. `municipios.geojson` pesa 2,4 MB: simplificar con `mapshaper -simplify 8% -o format=topojson` (≈250–350 KB).
3. 36 archivos JS/CSS sin empaquetar: un paso con `esbuild` (minificar y agrupar por vista) reduciría peticiones y ≈40 % del peso.
4. Hay 10 temporizadores `setInterval` independientes que refrescan fuentes; conviene uno solo, consciente de la visibilidad de la pestaña y de la vista activa.

## 4. Mantenibilidad

- **Código duplicado:** 11 copias de `escape()`, varias de `fetch` con tiempo límite, de validación de URL y de formato de moneda. Propuesta: un `nucleo.js` con utilidades compartidas, cargado primero.
- **Valores fijos que se vencerán:** `app.js` filtra votaciones recientes con `item.date > "2026-12-02"`; la ficha que se abre por defecto está fijada a "laura daniela beltran"; `index.html` trae cifras de costos escritas a mano que `costos.js` luego reemplaza (dos fuentes de verdad).
- **Código muerto:** `promesas.js`/`promesas.css` no se cargan y apuntan a `/api/curul/promesas`, que no existe. `tema.css`, `uniforme.css` y `navegacion.css` ya no se usan. Se pueden borrar.
- **Python:** conviven `urllib` y `requests`; `requirements-preview.txt` mezcla dependencias de ejecución y de Playwright. Unificar en `requests` y separar `requirements.txt` / `requirements-dev.txt`.

## 5. Calidad de datos

- **Partidos sin normalizar:** la misma colectividad aparece con varios nombres ("Pacto Histórico", "Partido Pacto Histórico", "Coalición Pacto Histórico", "Colombia Humana - Pacto Histórico"; "Partido Liberal" y "Partido Liberal Colombiano"; "Alianza Verde", "Partido Alianza Verde", "Alianza Verdes"…). El hemiciclo antiguo asignaba colores ciclando 10 tonos por orden alfabético, así que dos partidos podían compartir color y el color cambiaba según la vista. `partidos.js` ahora agrupa las variantes en 7 familias + "otros", con colores fijos validados para daltonismo. Lo ideal es normalizar también en `build-coverage.py`.

## 6. Seguridad (lo que ya está bien)

Todas las vistas escapan HTML antes de usar `innerHTML`; `contracts.js` restringe las URL a dominios oficiales; el servidor limita tamaños de respuesta y de cuerpo, usa `nosniff` y escucha solo en `127.0.0.1`. **Siguiente paso:** con las fuentes ya alojadas localmente es viable una `Content-Security-Policy` estricta (`default-src 'self'; connect-src 'self' https://app.senado.gov.co https://www.datos.gov.co …`).

## 7. Accesibilidad

Aplicado: foco visible en todo control, `prefers-reduced-motion` respetado, contraste corregido, colores de partido siempre acompañados de etiqueta y número, `forced-colors` para las barras. Pendiente: el hemiciclo de la portada no es navegable punto a punto con teclado (la alternativa accesible es el "Listado" de la vista Congreso, que conviene enlazar desde el gráfico).

## 8. Rediseño aplicado

- **Sistema de diseño** (`diseno.css`): fondo frío `#f3f5f8`, tinta `#0f1b2d`, acento cívico `#1f4fd8`, tricolor nacional solo como firma estructural (filete del encabezado, pie y marcas de sección), un único lenguaje para pestañas, filtros, campos y botones, radios por jerarquía y sin tarjetas dentro de tarjetas.
- **Tipografía:** Schibsted Grotesk (origen periodístico) en una sola familia, con escala fija; los antetítulos dejan de ir en mayúsculas sostenidas.
- **Navegación:** 13 enlaces sueltos pasan a 3 grupos (Congreso, Dinero público, Seguimiento) + Fuentes, con menús desplegables descriptivos, menú móvil a pantalla completa y atajos `/` o `Ctrl/⌘ + K` para buscar.
- **Portada:** hemiciclo protagonista con cuñas por partido (distribución clásica por ángulo, antes eran franjas concéntricas), barrido animado de curules al cargar, nombre y partido al pasar el cursor, clic que abre la ficha y leyenda para resaltar partidos.
- **Gráficos:** barras finas que crecen al aparecer, barra apilada de composición del gasto, tabla de inversión por sector con cifras legibles ("$12,91 billones") y miniatura de ejecución, mapa con estados de selección claros, información emergente unificada.
- **Transiciones:** entrada suave de cada vista, despliegues animados y estados de hover discretos.

## 9. Archivos tocados

Nuevos: `dist/diseno.css`, `dist/partidos.js`, `dist/fonts/*`, `dist/assets/favicon.svg`, `scripts/coverage_pack.py`, `AUDITORIA.md`.
Modificados: `dist/index.html`, `styles.css`, `inicio.js`, `inicio.css`, `app.js`, `navegacion.js`, `visualizaciones.js`, `inversion.js`, `mapa.js`, `mapa.css`, `obras.js`, `captura-historial.js`, `comparar.css`, `historial.css`, `promesas.css`, `alertas.js`, `comparar.js`, `historial.js`, `coverage.js`, `scripts/build-coverage.py`.
Sin uso (se pueden borrar): `dist/tema.css`, `dist/uniforme.css`, `dist/navegacion.css`, `dist/promesas.js`, `dist/promesas.css`.
