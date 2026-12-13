# Validación previa al lanzamiento

Fecha: 12 de diciembre de 2026.

Se revisaron cuatro frentes: la veracidad de los datos frente a las fuentes oficiales, la actualización automática, los datos nuevos que se podrían agregar y la presentación del sitio.

## Veredicto

Las cifras de dinero son fieles a las fuentes. En cambio, **hay datos sobre personas que hoy podrían acusar falsamente a congresistas de faltar o de no votar**, y conviene corregirlos antes de abrir el sitio. Además, la actualización automática tiene dos fallas que la congelan o hacen que muestre fechas viejas.

## 1. Veracidad de los datos

Los datos se compararon con muestras contra las fuentes oficiales.

| Área | Muestra | Resultado |
|---|---|---|
| Contratos del Congreso (SECOP II) | 10 contratos y conteo total | ✅ 10/10. Totales idénticos: Senado 1.163 contratos por $115.862 millones; Cámara 4.768 por $408.394 millones. |
| Financiación de campañas: totales | 8 congresistas contra el PDF del CNE | ✅ 8/8 exactos |
| Financiación de campañas: aportantes | 24 aportantes | ✅ Valores 24/24. ⚠️ 2 nombres incompletos (ver B5) |
| Cruce aportante × contrato | 8 aportantes, 38 contratos | ✅ 8/8. Ningún falso positivo en la muestra; el filtro por nombre ya había descartado 75. |
| Obras e inversión | 2 BPIN y 2 sectores | ✅ Coinciden al centavo. El avance físico guardado es un día más viejo, pero el sitio lo refresca en vivo. |
| Directorio | 103 senadores y 181 representantes | ✅ Completo, sin duplicados |
| Asistencia y votos del Senado | 3 sesiones completas | ✅ Ninguna contradicción. ⚠️ 3 senadores no se emparejan (ver A1) |
| Asistencia de la Cámara | Excel oficial completo | ✅ 170/170 coinciden. ⚠️ 11 representantes sin emparejar (ver A1) |
| Votos por municipio 2026 | 12 congresistas y 10 municipios | ✅ 12/12 coinciden con el dataset. Los totales por partido difieren menos de 0,05 % de los publicados. |
| Fichas de proyectos | 3 de 8 | ✅ Autores, números y fechas correctos. El estado del sitio va por delante de la página oficial, que está rezagada. |

## 2. Problemas encontrados, por prioridad

### A. Corregir antes de lanzar: afectan la reputación de personas reales

| # | Problema | Efecto | Dónde |
|---|---|---|---|
| A1 | **14 congresistas sin emparejar**: el nombre no coincide entre fuentes. Son 3 senadores (Blel Scaf, Hernández Silva, Pulido Hernández) y 11 representantes (Pérez, Rodríguez Canchimbo, Sabogal, Mello, Ballesteros, Álvarez Barrera, Castellanos, Mayusa, Sandoval, García, Quiñones D'Haro). | Aparecen **sin asistencias ni votos**, como si nunca hubieran ido. | `scripts/build-coverage.py` (emparejamiento por nombre) |
| A2 | **Sesión del 22 de julio de 2026 en el Senado**: la API devuelve 94 filas, todas «No asistió», con identificadores de senadores del período anterior. | El sitio dice que **37 senadores actuales no asistieron** ese día. Parece un registro sin capturar, no ausencias reales. | `scripts/build-coverage.py` |
| A3 | **La asistencia de la Cámara descarta estados**: incapacidad médica, fuerza mayor, comunicado de no asistencia y resolución (unos 270 registros). | Los porcentajes pueden quedar **inflados o desinflados**, sin que el usuario lo sepa. | `build-coverage.py`, `add_attendance` |
| A4 | **La única votación de la Cámara es de la Comisión Primera**, no de la plenaria, y el sitio no lo dice. Publica 24 «sí» cuando el acta dice 27, porque falta Quiñones D'Haro (A1) y el voto manual. | Puede parecer que el resto de la Cámara no votó, y el conteo no cuadra con el acta. | `coverage.js`, ficha de la votación |
| A5 | **Senado: la circunscripción de los 103 senadores dice «por verificar»**. | Se ve incompleto en todas las fichas. | `build-coverage.py` (~línea 96) |

### B. Corregir antes de lanzar: la automatización falla o muestra fechas falsas

| # | Problema | Efecto | Dónde |
|---|---|---|---|
| B1 | **El año 2026 está fijo en el código de contratos.** | **Desde el 1 de enero de 2027 no entran contratos nuevos**, aunque la corrida diaria salga «bien». | `build-contracts.py:25` |
| B2 | **La legislatura está fija en 2026-2027.** | Desde el 20 de julio de 2027 faltan los títulos de la legislatura nueva. | `proyectos_titulos.py:30` |
| B3 | **La portada dice «Corte de datos: 4 de diciembre»** con una fecha fija, aunque los contratos se renueven cada noche. «Noviembre de 2026» también está escrito a mano en Costos. | El visitante ve fechas que no corresponden a los datos. | `inicio.js:56`, `costos.js:19,35,128`, `index.html:632`, `app.js:993` |
| B4 | **No hay control de sanidad entre noches**: si SECOP devolviera la mitad de los contratos, se guardaría y publicaría igual. Si un paso falla, la corrida queda en verde. | Datos truncados publicados sin aviso. | `.github/workflows/actualizar.yml`, `verificar_publicacion.py` |
| B5 | **A algunos nombres de aportantes les falta la segunda línea** del PDF. Ejemplos: «PARTIDO DE LA UNION POR LA GENTE - PARTIDO», «FEDERACIÓN INTERNACIONAL DE PRENSA DE». Al menos 11 casos. | Aportante mal identificado. Los valores sí están bien. | `campanas.py:457-477` |
| B6 | **«Otros ingresos» son en realidad créditos bancarios** (anexo 6.3B). En un caso suman el 83 % de los ingresos de una campaña. | Etiqueta confusa. | `campanas.py:870`, `campanas.js` |

### C. Mejoras menores

- **Tipo de aporte:** 105 aportantes quedaron como «otro» porque no se detectó la columna marcada.
- **Contratos atípicos:** 2 contratos son el 61 % del total de la Cámara: UNP por $137.900 millones y gestión documental por $113.400 millones. Son fieles a SECOP, pero merecen un aviso de «valor atípico».
- **Partido:** 4 senadores tienen un partido distinto entre el listado del Senado y su API (Avella, Benavides, Mejía, López). Hay que definir cuál fuente manda.
- **Votos por municipio:** 19 congresistas sin mapa por homónimos o por no aparecer en el dataset. Ejemplo: Ana Paola Agudelo, con 103.213 votos.
- **Etiqueta:** Rangel Yánez figura como «Colombia Renaciente» en el sitio y como «PR1MERO CÓRDOBA» en la fuente electoral.
- **Fecha del plan de desarrollo:** el dataset de planes lleva un año sin actualizarse y el sitio no muestra esa fecha.

## 3. Actualización automática

| Datos | Estado |
|---|---|
| Contratos y títulos | ✅ Cada noche en GitHub Actions. Probado; el horario programado aún no ha corrido. Ver B1 y B2. |
| Campañas | ✅ Semanal desde el PC. ⚠️ Nadie se entera si el PC no corrió. |
| Asistencia y votos de la Cámara (`coverage.js`) | ❌ Manual, y ya está atrasado: la Cámara llega hasta el 19 de octubre. Es automatizable: los scripts que descargan el Excel y las actas ya existen. |
| Obras, fichas de proyectos, obligaciones, intereses | Curados a mano. Las obras se refrescan en vivo en el navegador. |
| Inversión inicial, costos | Copias de respaldo; los datos vivos llegan desde el navegador o el servidor local. |
| Votos por municipio | Fijos a propósito: el escrutinio está cerrado. |

## 4. Datos nuevos verificados en datos.gov.co

Todos tienen CORS abierto y licencia CC BY-SA 4.0.

| Prioridad | Dato | Fuente | Actualizado | Esfuerzo |
|---|---|---|---|---|
| 1 | **Asesores (UTL) de cada representante**: nombre, cargo y salario. Son 3.289 personas por $58.112 millones. | `7w3p-s9ve` | 10 nov 2026 | Pequeño |
| 2 | **Representantes legales de contratistas**, cruzados con **sanciones disciplinarias** (Procuraduría) y **multas de SECOP I** | `qmzu-gj57`, `iaeu-rcn6`, `4n4q-k399` | Dic 2026 | Medio |
| 3 | **Declaraciones de conflicto de interés (Ley 2013)** y **PEP**, que además dan la cédula para todos los cruces | `83qu-fqy5`, `3qxn-uc22` | Sep y nov 2026 | Medio |
| 4 | **Regalías por municipio**, para el mapa | `g4qj-2p2e` | 10 dic 2026 | Pequeño a medio |
| 5 | **Sentencias de la Corte con exhortos al Congreso**, para el seguimiento de obligaciones | `fbtr-7k2r`, `v2k4-2t8s` | Oct y nov 2026 | Medio |

**No existen como datos abiertos**:
- Gastos de campaña 2026: solo los de 2022; los de 2026 habría que sacarlos de Cuentas Claras.
- Resultados oficiales 2026 de la Registraduría.
- Viajes y viáticos de congresistas.
- Gaceta del Congreso e impedimentos.
- Pobreza municipal actualizada.

## 5. Presentación

**Lo que está bien:**
- En celular ninguna de las 10 vistas probadas se sale de la pantalla.
- Funcionan el modo claro y el oscuro.
- No hay botones sin nombre ni imágenes sin texto alternativo.
- La política de seguridad no bloquea nada.

**Lo que falta:**
- **Vista previa al compartir:** no hay imagen ni tarjeta para redes (`og:image`). Un enlace compartido en WhatsApp o en X se ve plano, y es el principal canal de difusión de un sitio así.
- **Peso de la portada:** 1,3 MB en 55 peticiones y 35 scripts; `coverage.js` pesa 563 KB. Cloudflare lo comprime, pero conviene cargarlo de forma diferida.
- **Celular:** el mapa queda debajo de los filtros; en Campañas, los 3 indicadores ocupan toda la pantalla.

**Ideas para escalar la presentación**, de mayor a menor impacto:
1. **«Tu municipio, tus congresistas»**: eliges tu municipio y ves a quién elegiste, cómo vota, cuánto dinero llega allí y qué contratos hay. Une votos, mapa e inversión en una sola historia personal.
2. **Hemiciclo de votación animado**: eliges una votación y cada curul se pinta de sí, no o ausente, con el resultado y los nombres al pasar el cursor.
3. **«Sigue el dinero»**: un diagrama de flujo aportante → campaña → congresista, con las entidades que contrataron a ese aportante.
4. **Tarjetas para compartir por congresista**: una imagen generada con sus cifras clave, para que cada ficha compartida en redes se vea profesional.
5. **Línea de tiempo por congresista**: elección, aportes, votos, asistencia y contratos de sus aportantes, en orden.
6. **Relatos guiados («scrollytelling»)**: 2 o 3 historias destacadas, como el derecho al cuidado o los contratos más grandes, que se arman al desplazarse.

## 6. Estado de las correcciones (12 de diciembre de 2026)

Todas las correcciones de las secciones A, B y C están aplicadas, y los datos se regeneraron. Una revisión de código independiente encontró 4 problemas en los propios cambios, y también se corrigieron.

| # | Resultado |
|---|---|
| A1 | Los 14 congresistas tienen asistencia y votos. El Senado se empareja por el identificador de la API, y hay una tabla de equivalencias de nombres publicada. Si alguien queda sin registros, la actualización se detiene. |
| A2 | La sesión del 22 de julio de 2026 se marca «sin registro disponible»; ningún senador aparece ausente ese día. Se corrigió además el caso de un homónimo del período anterior (Benavides Mora). |
| A3 | Se conservan los 9 estados de la Cámara, agrupados en asistió, ausencia justificada y sin excusa. Se aplica la misma regla en la consulta en vivo. |
| A4 | La votación se rotula como Comisión Primera, con sus 39 integrantes. Se muestra el conteo del acta (27 sí y 5 no) y su diferencia interna. Quien no integra la comisión aparece como «no es integrante», no como ausente. |
| A5 | La circunscripción sale del escrutinio: 100 senadores por la nacional y 2 por la especial indígena. Iván Cepeda ocupa la curul del Estatuto de la Oposición y aparece como «Oposición». |
| B1, B2 | El año de los contratos y las legislaturas se calculan solos. De enero a marzo se conserva también el año anterior. |
| B3 | La portada muestra «Última actualización de datos», con el detalle por fuente (`dist/actualizacion.json`). En Costos, Obras e Inversión, las fechas salen de los datos. |
| B4 | Hay controles de sanidad: se aborta si los contratos caen más de 20 % y si los títulos resueltos caen por debajo del 90 % (con una tolerancia de 4). La verificación revisa tamaño y frescura. El job queda en rojo y GitHub avisa si algo falla, y se abre un issue si las campañas llevan más de 10 días sin actualizarse. |
| B5, B6 | Se corrigieron 57 nombres de aportantes. «Otro» bajó de 105 a 39 casos. Los créditos bancarios se muestran aparte en 60 fichas, y se refuerza el enmascaramiento de cédulas escritas con puntos. |
| C | La partición del partido de elección es la de la lista: Avella y Benavides en el Pacto. Hay un aviso de valor atípico en 3 contratos. Ana Paola Agudelo y Corcho ya tienen mapa de votos. Se muestra la fecha del plan de desarrollo. |
| Extra | La asistencia de la Cámara entra a la actualización nocturna. Los datos se revalidan en cada visita, para no mezclar código nuevo con datos viejos. Se agregaron la imagen de vista previa para redes y un mapa más compacto en celular. |

**Pendientes de verificar a mano:**
- ~~Iván Cepeda~~: resuelto. Ocupa la curul del Estatuto de la Oposición (Ley 1909 de 2018, art. 24) por quedar segundo en la elección presidencial; la aceptó ante el CNE el 24 de junio de 2026. Ejerce: 38 sesiones con registro y 155 votos nominales. Ahora aparece como «Oposición», igual que su fórmula, Aida Quilcué, en la Cámara.
- Manzur (1 de 38 sesiones) y García Turbay (4 de 38) aparecen ausentes casi siempre desde agosto. Puede ser una licencia o un reemplazo; conviene confirmarlo antes de lanzar.
- 15 representantes de las circunscripciones de paz no tienen mapa de votos, porque el dataset no trae esas circunscripciones.
