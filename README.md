# Hackathon Infrafuturo — Vigía

Vigía vigila los datos personales que pasan por los agentes de código y por los repos de una empresa. Lo hicimos para el track **Infraestructura y DevTools** de Hack Infra Futuro (5–6 dic 2026).

- **Guardia.** Un hook para Claude Code. Si un prompt o una herramienta del agente lleva un RUT, un CPF o un dato de salud, lo frena o lo enmascara antes de que salga, y guarda la evidencia.
- **Patrulla.** Lee un repo de GitHub en solo lectura y encuentra datos personales en logs y fixtures, credenciales escritas y agentes con permisos de más. Muestra solo lo que cambió desde la última vez.

Cada hallazgo trae la ley que aplica según el país del dato, la multa máxima con su cálculo, la cita literal del artículo (verificada contra el texto oficial) y un expediente para Skyward y el abogado.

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
| Búsqueda en Chroma + Mistral eligiendo la cita | Código listo y con tests usando respuestas simuladas. **Falta probar con llaves reales.** Sin llaves usa búsqueda local (BM25) y cita en modo local |
| Expediente JSON (Skyward) y memo Markdown (abogado) | Funciona. El formato para Skyward es una propuesta nuestra: Skyward no tiene API pública |
| Reporte HTML | Funciona |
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

# Reporte HTML y expediente de un hallazgo
node dist/vigia.mjs report
node dist/vigia.mjs expediente <id>
```

Para activar Mistral y Chroma, copia `.env.example` a `.env` y llena `MISTRAL_API_KEY` y `CHROMA_API_KEY` (con tenant y base) o `CHROMA_URL`. Claude y DeepSeek sirven de respaldo si Mistral falla.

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
