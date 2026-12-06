# Hackathon Infrafuturo — Vigía

Vigía vigila los datos personales que pasan por los agentes de código y por los repos de una empresa. Lo hicimos para el track **Infraestructura y DevTools** de Hack Infra Futuro (5–6 dic 2026).

- **Guardia.** Un hook para Claude Code. Si un prompt o una herramienta del agente lleva un RUT, un CPF o un dato de salud, lo frena o lo enmascara antes de que salga, y guarda la evidencia.
- **Patrulla.** Lee un repo de GitHub en solo lectura y encuentra datos personales en logs y fixtures, credenciales escritas y agentes con permisos de más. Muestra solo lo que cambió desde la última vez.
- **Registro de IA.** En cada patrulla arma solo el inventario de agentes, servidores MCP, SDKs y modelos del repo, con su riesgo (lo que pide el AI Act y la Ley 21.719 para documentar tratamientos).
- **Agente de fondo.** Nadie le escribe "revisa esto": se despierta con los webhooks de GitHub, con lo que frena Guardia o con una ráfaga inusual, decide con Mistral qué hacer y abre el issue él mismo, sin duplicar. Las multas no las decide la IA: salen de reglas y del texto oficial.

Cada hallazgo trae la ley que aplica según el país del dato, la multa máxima con su cálculo, la cita literal del artículo (verificada contra el texto oficial y confirmada en la versión vigente vía Croma) y un expediente para Skyward y el abogado.

Sponsors que usa: **Mistral** (busca y cita el artículo) y **Croma** (texto vigente de las leyes de Chile y Brasil).

El pitch está en [PITCH.md](PITCH.md). Un ejemplo real de salida está en [docs/ejemplo](docs/ejemplo/).

## Qué funciona hoy y qué no

| Pieza | Estado |
|---|---|
| Detector de RUT, CPF, SSN, DNI/NIE y tarjetas, con dígito verificador | Funciona, con tests |
| Guardia (hook de Claude Code) | Funciona con eventos en el formato real de Claude Code. **Falta probarlo dentro de Claude Code y grabar el video** |
| Patrulla de GitHub | Funciona contra un repo real: `lorenzoampuero/vigia-demo-clinica-andes` (privado, datos ficticios) |
| Corpus legal: 21 artículos de GDPR, AI Act, Ley 21.719 y LGPD | Descargado de EUR-Lex, LeyChile y Planalto (`npm run corpus`) |
| Multa por hallazgo con su fuente | Funciona. Cifras revisadas contra los textos oficiales |
| Citas verificadas | Funciona: cada cita se compara con el artículo y se descarta si no está |
| Mistral busca el artículo y elige la frase | **Probado con la API real.** Rechaza citas inventadas o de un par de palabras. Sin llave usa búsqueda local (BM25) y cita en modo local |
| Croma confirma la cita contra el texto vigente | **Probado con la API real.** Trae la Ley 21.719 (Ley Chile) y la LGPD (Planalto) al día: 2 créditos por patrulla, una vez al día. Hoy Croma entrega cortada la Ley 21.719 y no trae los arts. 34 ter, 34 quáter y 35: Vigía los marca "no disponible en Croma" y cita la copia oficial descargada |
| Expediente JSON (Skyward) y memo Markdown (abogado) | Funciona. El formato para Skyward es una propuesta nuestra: Skyward no tiene API pública |
| Reporte HTML | Funciona. Un solo reporte con lo que frenó Guardia (`.vigia/evidence.jsonl`), lo que encontró la Patrulla, las citas y los enlaces a cada expediente |
| Vigía en cada Pull Request (GitHub Action) | **Probado en GitHub:** el [PR de demo](https://github.com/lorenzoampuero/vigia-demo-clinica-andes/pull/1) agrega un CPF en un log y el check queda en rojo, con la línea anotada y la multa LGPD vigente. Lo que ya estaba en `main` se informa sin bloquear |
| Registro de IA (`vigia registro`) | Funciona, con tests. En el demo marca el MCP de Postgres con credencial y el agente con `bypassPermissions` como riesgo alto. Las credenciales quedan como `****` |
| Agente de fondo (`vigia agent`) | **Probado en vivo con Mistral, Croma y GitHub.** Una ráfaga de 3 datos frenados por Guardia en la misma sesión abrió sola el [issue #3](https://github.com/lorenzoampuero/vigia-demo-clinica-andes/issues/3). El modelo solo puede subir la urgencia que fijan las reglas, nunca bajarla; sin llave decide con reglas |
| Patrulla diaria que abre issues | Workflow listo (`docs/github/vigia-diaria.yml`, cron + manual, `issues: write`). Máximo 5 issues por patrulla y nunca repite uno abierto |
| GitLab | Plantilla en `docs/gitlab/.gitlab-ci.yml` (MR + patrulla programada). **No probada en un GitLab real.** Los issues de GitLab quedan para después: hoy deja las acciones como artefacto |
| Landing | `landing/index.html`, con el reporte real al lado |
| Patrulla de AWS y Azure, alerta por voz (ElevenLabs), PDF | **Siguiente paso.** No está construido |

## Lo que viene de Fencia

Fencia (fencia.co) es una empresa real de uno de nosotros. Vigía es un proyecto aparte:

- Copiamos algunos archivos de Fencia a `lib/` sin cambiarlos. El repo original no se tocó.
- No usamos la base de datos, las cuentas ni las llaves de Fencia.

| Copiado de Fencia, sin cambios | Para qué lo usa Vigía |
|---|---|
| `lib/agents/runtime/*` | Clasificar cada evento del hook (shell, web, MCP, archivo) |
| `lib/agents/configs.ts`, `posture.ts` | Reglas sobre la configuración del agente (permisos, MCP sin versión fija) |
| `lib/discovery/*`, `lib/sources/*` | Extraer datos de los archivos del repo |
| `lib/patrol/changes.ts` | Comparar dos patrullas |
| `lib/core/evidence-verification.ts` | Verificar que una cita esté en el texto oficial |

Todo lo que está en `lib/vigia/`, `scripts/`, `data/laws/` y `demo/` es nuevo, hecho en la hackathon: detector por país, Guardia, patrulla de GitHub, corpus legal, motor de citas, multas, expediente y reporte.

## Cómo se usa

```powershell
npm install
npm test
npm run build
```

```powershell
# Guardia: escribe los hooks en .claude/settings.json de ese proyecto
node dist/vigia.mjs install C:\ruta\al\proyecto

# Patrulla de un repo (usa GITHUB_TOKEN o la sesión de gh)
node dist/vigia.mjs patrol owner/repo --empresa "Clínica Andes SpA"

# Reporte HTML (Guardia + Patrulla) y expediente de un hallazgo
node dist/vigia.mjs report
node dist/vigia.mjs expediente <id>

# En un PR: patrulla la rama base y luego el PR; solo lo nuevo con multa pone el check en rojo
node dist/vigia.mjs patrol --dir base --repo owner/repo --commit <sha-base>
node dist/vigia.mjs patrol --dir head --repo owner/repo --commit <sha-pr> --ci

# Inventario de IA del repo
node dist/vigia.mjs registro owner/repo

# Patrulla programada: el agente abre issues de lo nuevo (sin duplicar)
node dist/vigia.mjs patrol owner/repo --issues

# Agente de fondo: escucha webhooks de GitHub y eventos de Guardia
node dist/vigia.mjs agent --port 8787 --repo owner/repo
$env:VIGIA_AGENT_URL = "http://127.0.0.1:8787"   # así Guardia lo despierta

# Antes del pitch: revisa Guardia, agente, llaves y GitHub (no cambia nada)
node dist/vigia.mjs demo --dir C:\ruta\al\proyecto
```

**Inkling 2 Mini (Velum Labs).** Si pones `INKLING_API_KEY` e `INKLING_BASE_URL` en `.env` (API compatible con OpenAI), Inkling queda de respaldo de Mistral. Con `VIGIA_AGENT_IA=inkling`, el agente de fondo decide primero con Inkling. Mistral sigue citando la ley.

El agente escucha en `127.0.0.1` y solo acepta `/evento` y `/patrullar` desde el mismo computador. Para recibir webhooks de GitHub desde afuera, define `VIGIA_WEBHOOK_SECRET` (se verifica la firma `X-Hub-Signature-256`). Usa `mistral-small-latest` para decidir rápido (`VIGIA_AGENT_MODEL` lo cambia). Lo que decide queda en `.vigia/agente.jsonl`, y sin GitHub cada acción queda en `.vigia/acciones/`.

El workflow listo para copiar está en el repo de demo: `.github/workflows/vigia.yml`. Usa la copia de Vigía de la rama base, así un PR no puede cambiar a su propio auditor. `MISTRAL_API_KEY` y `CROMA_API_KEY` van como secrets del repo y son opcionales.

Para activar los sponsors, copia `.env.example` a `.env` y llena `MISTRAL_API_KEY` y `CROMA_API_KEY` (de platform.usecroma.com/keys). Claude y DeepSeek sirven de respaldo si Mistral falla. Si `GITHUB_TOKEN` no tiene acceso al repo, Vigía usa la sesión de `gh`.

### Cómo se decide una cita

1. **La regla** elige el artículo infringido y el tramo de multa. El modelo no decide la multa.
2. **Mistral** busca otros artículos que apliquen y copia la frase exacta.
3. **El verificador** (copiado de Fencia) descarta la frase si no está en el artículo, o si es un término suelto.
4. **Croma** confirma que la frase sigue en el texto vigente de la ley. Si la ley cambió, la cita sale marcada para revisar.

### Guardia en Claude Code

| Qué pasa | Qué hace Guardia |
|---|---|
| Pegas un RUT en el chat | Bloquea el mensaje y te da la versión enmascarada para reenviar |
| El agente intenta mandar el dato fuera (`curl`, WebFetch, MCP) | Niega la acción y le dice al agente por qué |
| El agente escribe el dato en un archivo | Te muestra la versión enmascarada y te pide confirmar |
| El agente lee un archivo con datos | Le avisa que no los repita |

Cada caso queda en `.vigia/evidence.jsonl` con el tipo de dato, el país, la ley y una huella con sal. Nunca guarda el valor. Si el hook falla, deja pasar la acción (no bloquea el trabajo); con `VIGIA_DEBUG=1` muestra la causa.

## Cómo calcula la multa

La regla decide el artículo y el tramo; el modelo solo elige la cita. Es la multa máxima: la califica la autoridad y la revisa el abogado.

| Ley | Tramo | Máximo |
|---|---|---|
| Ley 21.719 (Chile), art. 35 | Falla de seguridad (34 ter j): grave | 10.000 UTM ≈ $728 M CLP |
| | Confidencialidad de datos sensibles (34 quáter d): gravísima | 20.000 UTM ≈ $1.456 M CLP |
| LGPD (Brasil), art. 52 II | Cualquiera | 2 % de la facturación en Brasil, tope R$ 50 M por infracción |
| GDPR, art. 83.4 / 83.5 | Seguridad / principios y datos sensibles | 10 M€ o 2 % / 20 M€ o 4 %, el mayor |

- La UTM usada es la de diciembre de 2026 según el SII: $72.802.
- La Ley 21.719 se puede exigir desde el 15 de octubre de 2027. Vigía la marca como "exposición futura". La LGPD y el GDPR ya rigen.
- Una mala configuración del agente se califica como riesgo de seguridad (grave), nunca como filtración. Si su severidad es baja o media, no lleva cifra.
