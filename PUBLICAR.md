# Publicar Curul Abierta en Cloudflare Pages

Se publica solo la carpeta `dist/`. La forma normal es automática, con GitHub Actions (abajo); `scripts/publicar.ps1` queda como publicación manual desde el PC.

## Pasos

1. Crea una cuenta gratuita en <https://dash.cloudflare.com/sign-up>.
2. Inicia sesión desde la terminal: `npx wrangler login` (abre el navegador; no se guardan tokens en el proyecto).
3. Configura el correo de contacto en la sección Metodología (`#metodologia`) de `dist/index.html`: el elemento con atributo `data-contacto` debe tener un `href` real (no `PENDIENTE`).
4. Prueba en local con las mismas cabeceras y 404 que Pages: `python scripts/servir_estatico.py` y abre <http://127.0.0.1:8791/>. Revisa la consola del navegador por bloqueos de CSP.
5. Publica: `pwsh scripts/publicar.ps1` (opcional `-ProjectName otro-nombre`). El script ejecuta antes `python scripts/verificar_publicacion.py` y no publica si falla. La primera vez wrangler puede pedir crear el proyecto `curul-abierta`.

## Qué funciona en estático

Todo lo que lee archivos de `dist/` (JSON, geo, votos) y las consultas del navegador directamente a las APIs abiertas (Senado, datos.gov.co). La CSP (`dist/_headers`) solo permite esos orígenes.

Las rutas `/api/curul/*` de `scripts/serve-curul.py` no existen en estático y responden 404 real (gracias a `404.html`), de modo que el frontend usa sus copias de respaldo:

- costos (`/api/curul/costos`)
- historial (`/api/curul/historial`)
- asistencia de la Cámara
- comparador de proyectos y de votos de la Cámara
- consultas territoriales en vivo

Mientras no haya servidor, esas secciones muestran los datos de respaldo incluidos en `dist/`.

## Advertencia: nunca publiques `data/`

La carpeta `data/` (datos crudos, PDF, bases locales) no debe subirse jamás. Wrangler solo sube `dist/`; no copies nada de `data/` allí. El verificador rechaza `.pdf`, `.parquet`, `.sqlite`/`.db`, `.py`, `.log`, carpetas `raw/` y archivos de más de 25 MiB.

## Actualización y publicación automáticas

Repositorio: <https://github.com/FazeMike1/curul-abierta>. Flujo: `.github/workflows/actualizar.yml`.

| Qué | Dónde | Cuándo |
|---|---|---|
| Contratos (SECOP II) y títulos de proyectos | GitHub Actions | Cada noche, 02:00 (hora de Colombia) |
| Financiación de campañas (CNE × SECOP II) | Este PC: `scripts/actualizar.ps1`, tarea semanal | Domingos 03:00; la primera semana del mes, renovación completa |
| Publicación en Cloudflare Pages | GitHub Actions | Después de la corrida nocturna y con cada push a `main` que toque `dist/` |

Las campañas no pueden correr en GitHub: los PDF del CNE traen cédulas completas. El PC solo sube `dist/campanas-data.json`, ya anonimizado y verificado.

GitHub Actions publica solo si:
1. existe el secreto `CLOUDFLARE_API_TOKEN`, y
2. `scripts/verificar_publicacion.py` pasa completo, incluido el correo de contacto.

Si falta alguna de las dos, los datos se actualizan y se guardan en el repositorio, pero no se publica.

### Crear el token de Cloudflare (una sola vez)

1. Entra a <https://dash.cloudflare.com/profile/api-tokens> y haz clic en **Create Token**.
2. Elige **Create Custom Token**.
   - Nombre: `curul-abierta-actions`.
   - Permisos: **Account → Cloudflare Pages → Edit**.
   - Account Resources: tu cuenta.
3. Crea el token y copia el valor. Cloudflare lo muestra una sola vez.
4. Guárdalo como secreto del repositorio. El comando te pide pegarlo, y así el valor no queda en el historial de la terminal:

   ```powershell
   gh secret set CLOUDFLARE_API_TOKEN --repo FazeMike1/curul-abierta
   ```

El ID de la cuenta ya está guardado como variable del repositorio (`CLOUDFLARE_ACCOUNT_ID`).

### Correr a mano

```powershell
gh workflow run actualizar.yml --repo FazeMike1/curul-abierta
```

Para ver el resultado: <https://github.com/FazeMike1/curul-abierta/actions>.

## Cómo actualizar a mano

1. Ejecuta los scripts de `scripts/` que regeneran los datos de `dist/` (campañas, votos, historial, etc.).
2. Si cambias el script en línea de `index.html` (tema), el verificador imprimirá el hash nuevo: pégalo en `dist/_headers`.
3. Si cambias un JS o CSS, sube su `?v=` en `index.html` (caché de 1 día).
4. Vuelve a ejecutar `pwsh scripts/publicar.ps1`.
