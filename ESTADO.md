# Curul Abierta: estado del proyecto

Corte: 12 de diciembre de 2026.

## Cómo verlo

Para ver el sitio tal como quedará publicado:

```powershell
python scripts/servir_estatico.py
```

Luego abre http://localhost:8791. Ahí funciona todo lo publicable, salvo las rutas `/api/curul/*`, que solo existen con el servidor completo.

Para ver también el historial, los costos en vivo y el comparador de proyectos:

```powershell
python scripts/serve-curul.py --port 8765
```

Luego abre http://localhost:8765.

## Qué hay hoy

Columna «Se actualiza»:
- **En vivo**: el navegador consulta la fuente oficial en cada visita.
- **Nocturna**: la renueva `scripts/actualizar.ps1`.
- **Manual**: hay que editarla o correr el script a mano.

| Vista | Qué muestra | Fuente principal | Se actualiza |
|---|---|---|---|
| Inicio y Congreso | Hemiciclo por cámara y partido, buscador y ficha de cada congresista | Senado, Cámara | En vivo, con respaldo |
| Ficha del congresista | Asistencia, votos, campaña, intereses y votos por municipio | Varias | Según cada capa |
| Comparar congresistas | Hasta 6 perfiles lado a lado | Senado, Cámara | En vivo y manual |
| Asistencia | Asistencia por sesión | API del Senado y actas de la Cámara | Senado: en vivo. Cámara: manual |
| Decisiones | Votaciones recientes y 8 fichas de proyectos con trámite y votos nominales | Senado, Cámara | En vivo y manual |
| Proyectos de ley | Catálogo por legislatura | Senado, Cámara | Requiere el servidor completo |
| Costos | Costo mensual del Congreso por rubro | Presupuesto (PTE) | Requiere el servidor completo; en estático, respaldo |
| Contratos | Contratos de Senado y Cámara, con adiciones y prórrogas | SECOP II | Nocturna |
| Alertas de contratación | Concentración y recurrencia por proveedor | SECOP II | Nocturna |
| Financiación de campañas | 259 de 284 congresistas; 2.790 aportantes, de los que 780 tienen contratos con el Estado | CNE (Cuentas Claras) × SECOP II | Nocturna |
| Inversión y planes | Inversión por sector, inicial frente a vigente y pagado | DNP, SIIF | En vivo, con respaldo |
| Obras de transporte | 6 corredores de Invías: presupuesto, pagos, contratos y avance | DNP, SECOP II, Invías | En vivo y manual |
| Mapa territorial | Inversión, contratos y obras por departamento o municipio; votos 2026 por municipio | DNP, SECOP II, Registraduría (dataset de terceros) | En vivo; los votos son fijos |
| Historial de cambios | Antes y después de presupuestos, contratos y obras | Capturas propias | Requiere el servidor completo |
| Seguimiento | Obligaciones de las leyes hasta su ejecución | Curaduría | Manual |
| Metodología y correcciones | Cómo se hace cada cruce, privacidad, limitaciones y réplica | — | Manual |
| Fuentes | Cada fuente con su enlace y fecha de corte | — | Automática |

### Publicación y automatización

- Publicación preparada para **Cloudflare Pages**, gratis. Ya hiciste el login de wrangler.
- Cabeceras de seguridad estrictas, página 404 y verificación previa: privacidad, archivos prohibidos, código en línea y contacto.
- **Tarea nocturna a las 2:00**: actualiza los datos y publica solo si la verificación pasa.

## Qué falta

### Para salir al público

- [ ] **Correo de contacto**: `dist/index.html`, línea ~1092. Sin el correo, la verificación bloquea la publicación. La tarea nocturna sigue actualizando los datos en tu PC, pero no publica.
- [ ] Primera publicación manual: `pwsh scripts/publicar.ps1`.
- [ ] Revisar la vista en móvil y el modo claro de «Metodología».
- [ ] Confirmar que el gráfico incrustado de Sinergia (DNP) carga dentro del sitio publicado.

### Fase 0: que el sitio no dependa de tu PC

- [ ] Repositorio git y GitHub.
- [ ] GitHub Actions con la misma actualización nocturna. Hay que probar si el CNE y el Senado aceptan conexiones desde servidores fuera de Colombia.
- [ ] Pruebas automáticas de los datos: cifras que cambian demasiado de una noche a otra, archivos vacíos.

### Fase 1: profundizar lo que ya existe

- [ ] **Representantes legales**: cruzar aportantes de campañas con los representantes legales de las empresas contratistas (RUES o SECOP).
- [ ] **Gastos de campaña**: hoy solo están los ingresos (anexos 6.1B, 6.2B y 6B).
- [ ] **SECOP I y multas o sanciones** a contratistas.
- [ ] **Listas cerradas**: atribuir los votos del partido a quienes fueron elegidos sin voto preferente.
- [ ] **Asistencia de la Cámara automática**: hoy depende de actas y Excel descargados a mano.
- [ ] **Registro de intereses** (Ley 2013): está vacío. Hay que cargar declaraciones a mano (`python scripts/intereses.py --plantilla <id>`).

### Fase 2: fuentes nuevas

- [ ] Gaceta del Congreso e impedimentos o recusaciones declarados.
- [ ] Control político: citaciones y debates.
- [ ] Planta de las UTL (asesores de cada congresista).
- [ ] Normas vigentes (SUIN) y sentencias de la Corte Constitucional sobre las leyes aprobadas.
- [ ] Presupuesto 2027, regalías (SGR) e indicadores del DANE por territorio.

### Fase 3: para el ciudadano

- [ ] Alertas: avisar cuando cambie algo de un congresista o contrato que sigues.
- [ ] Línea de tiempo por congresista.

### Fase 4: apertura

- [ ] Descarga de los datos abiertos (CSV o JSON) con licencia.
- [ ] Botones para compartir, RSS y mejoras de rendimiento.

## Riesgos y limitaciones conocidas

- Los votos por municipio vienen de un dataset de terceros: está procesado desde el escrutinio oficial, pero no es la fuente directa.
- 25 congresistas no tienen informe de campaña publicado o legible.
- Los informes del CNE se leen desde PDF; un error de lectura puede afectar una cifra.
- `data/` nunca se publica: contiene PDF con cédulas completas.
