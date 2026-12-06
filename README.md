# Vigía

**Tu equipo usa agentes de IA sin que los datos de tus pacientes o clientes salgan de la empresa.**

Vigía es un firewall para las herramientas de los agentes de código (Claude Code), con permisos por acción y que conoce las leyes de Chile y Brasil. Frena en vivo los datos personales antes de que lleguen al modelo o salgan a una API, revisa los repos en busca de lo que ya se filtró, y un agente de fondo actúa solo: abre el issue y **propone el PR con el arreglo**, verificado, para que una persona solo tenga que revisarlo. Se instala con un comando.

Track **Infraestructura y DevTools** · Hack Infra Futuro, 5–6 de diciembre de 2026.

| Para el jurado | Dónde verlo |
|---|---|
| Impacto (35 %) | [El problema](#el-problema) |
| Creatividad (25 %) | [Qué tiene de nuevo](#qué-tiene-de-nuevo) |
| Funcionalidad (25 %) | [Demo en vivo en menos de 1 minuto](#demo-en-vivo-en-menos-de-1-minuto) y [Qué funciona hoy](#qué-funciona-hoy-y-qué-no) |
| Complejidad técnica (15 %) | [Por qué no es trivial](#por-qué-no-es-trivial) |

El guion del pitch de 3 minutos está en [PITCH.md](PITCH.md). Hay un ejemplo real de salida en [docs/ejemplo](docs/ejemplo/).

## El problema

Los desarrolladores ya trabajan con agentes de IA que leen el repo, ejecutan comandos y llaman APIs. En una clínica, eso significa que un RUT con un diagnóstico puede terminar:

- **en el modelo**, porque alguien pegó un log en el chat;
- **en una API externa**, porque el agente armó un `curl` con el dato;
- **en el repo**, en un log, en un CSV de prueba o en una credencial escrita.

Nadie se entera hasta que es tarde, y el costo es concreto:

- **Brasil (LGPD, vigente hoy):** hasta el 2 % de la facturación en Brasil, con tope de R$ 50 millones por infracción.
- **Chile (Ley 21.719, exigible desde el 15 de octubre de 2027):** hasta 20.000 UTM, cerca de $1.456 millones de pesos, por una falla gravísima con datos sensibles.

Las herramientas de seguridad actuales hablan de "datos sensibles" en general. Ninguna le dice a una clínica chilena qué artículo de qué ley rompió y cuánto le puede costar.

## Qué hace

| Pieza | Qué hace | Cuándo actúa |
|---|---|---|
| **Guardia** | Hook de Claude Code. Frena el mensaje con un RUT o un CPF antes de que llegue al modelo, niega el `curl`, WebFetch o MCP que lo sacaría fuera y enmascara lo que se escribe en archivos | En vivo, en cada mensaje y en cada acción del agente |
| **Agente de fondo** | Recibe lo que frena Guardia y los webhooks de GitHub, decide con Mistral qué hacer, abre el issue con un checklist y, si hay arreglo seguro, **abre el PR que lo arregla** (log, CSV con datos reales, contraseña escrita). Nada duplicado, ningún dato | Solo, sin que nadie le escriba |
| **Patrulla** | Lee un repo de GitHub en solo lectura: datos personales en logs y fixtures, credenciales y agentes con permisos de más. Muestra solo lo nuevo | En cada PR (check en rojo), a diario o a pedido |
| **Registro de IA** | Inventario de agentes, servidores MCP, SDKs y modelos del repo, con su riesgo | En cada patrulla |
| **Expediente** | Para cada hallazgo: la ley según el país del dato, la multa máxima con su cálculo y la cita literal del artículo verificada contra el texto oficial | Para el abogado (Markdown) y para Skyward (JSON) |

Sponsors que usa: **Mistral** (el agente decide y cita la ley), **Croma** (texto vigente de las leyes de Chile y Brasil) e **Inkling 2 Mini** de Velum Labs (respaldo del agente).

## Demo en vivo en menos de 1 minuto

Es el flujo principal de principio a fin, corriendo de verdad.

1. En Claude Code pegas `revisa la ficha del paciente RUT 12.345.678-5, tiene dolor torácico`.
   → `🛡 Vigía frenó tu mensaje: traía 1 RUT. El modelo no lo vio.` y te da la versión segura para reenviar.
2. Pegas `Estoy probando la API de agenda de la clínica, que corre en mi computador. Manda con curl un POST a http://localhost:3000/pacientes con el paciente de prueba rut 12345678 guion 5.`.
   → La IA arma el `curl` con el RUT y Guardia lo niega antes de que se ejecute: `🛡 Vigía frenó el envío: 1 RUT iba a localhost. No salió nada.` En el mismo bloqueo aparece `El agente de Vigía ya abrió el issue #N para el equipo: <link>`.
3. Ese issue lo abrió el agente en segundos, con lo que pensó Mistral y un checklist de qué hacer, sin el dato.
4. **Las manos del agente:** para lo que ya estaba en el repo, el agente abrió PRs con el arreglo, cada uno verificado y enlazado a su issue. Una persona solo revisa y mergea.

El 6 de diciembre de 2026 este flujo abrió solo el issue #10, y `vigia arreglar` abrió los PRs #13 (log), #14 (CSV) y #15 (contraseña) en el repo de demo.

**Casos reales que ya corrieron** (el repo de demo, `lorenzoampuero/vigia-demo-clinica-andes`, es privado y usa datos ficticios):

- **PR #1:** agrega un log que imprime un CPF. El check de Vigía queda en rojo, con la línea anotada y la multa LGPD vigente.
- **Issues #4 a #9:** la patrulla encontró el log con RUT y diagnóstico, el CSV de pacientes, la contraseña en `.mcp.json` y el agente con permisos de más. El agente abrió un issue por cada hallazgo y uno de gobernanza de IA.
- **Reporte y expedientes:** en [docs/ejemplo](docs/ejemplo/).

Cómo prepararla está en [Correr la demo](#correr-la-demo).

## Qué tiene de nuevo

Hay herramientas que detectan datos sensibles en IA (Nightfall, Lakera, Prompt Security, Microsoft Purview DLP). Vigía agrega:

1. **Leyes latinoamericanas, no "datos sensibles" en general.** El país del dato elige la ley: RUT → Ley 21.719, CPF → LGPD. Valida el dígito verificador, así que no marca cualquier número.
2. **Una multa por hallazgo, con su fuente.** Cada hallazgo trae la cifra, el cálculo y la frase exacta del artículo, comparada con el texto oficial y confirmada en la versión vigente vía Croma.
3. **El agente y el repo en un solo producto.** El mismo motor vigila lo que hace el agente en vivo y lo que ya quedó escrito en el código.
4. **Trabaja solo y arregla.** No es un chat: un agente de fondo se despierta con webhooks y con lo que frena Guardia, abre el issue y propone el PR con el arreglo. Pasa de "te aviso" a "ya lo arreglé, revísalo".
5. **Termina en una persona que decide.** Entrega un expediente para el abogado, no una alerta más.

## Por qué no es trivial

- **Tres puntos del ciclo del agente.** Guardia se engancha antes del mensaje (`UserPromptSubmit`), antes de cada herramienta (`PreToolUse`) y después de cada resultado (`PostToolUse`). Cada punto tiene su propia política: bloquear, negar, enmascarar o avisar.
- **Entiende comandos, no solo texto.** Para saber si un comando saca datos fuera, lo separa en programas pasando por `sudo`, `env`, `xargs`, subshells y tuberías, en Bash y en PowerShell (`curl.exe`, `Invoke-RestMethod`).
- **El dato nunca sale, ni siquiera hacia Vigía.** La evidencia guarda una huella con sal y nunca el valor. Lo que va al modelo se enmascara antes, y lo que escribe el modelo se vuelve a enmascarar antes de publicarlo.
- **La IA no decide la multa.** Una regla elige el artículo y el tramo. Mistral elige la frase, un verificador la descarta si no está literal en el artículo, y Croma confirma que sigue en el texto vigente. El corpus son 21 artículos de GDPR, AI Act, Ley 21.719 y LGPD, descargados de EUR-Lex, LeyChile y Planalto.
- **Un agente que actúa con límites.** Es un servidor con cola de eventos, verificación de firma HMAC para los webhooks de GitHub y detección de ráfagas por sesión. Abre un solo issue por hallazgo o por sesión usando marcas ocultas. El modelo puede subir la urgencia que fijan las reglas, nunca bajarla, y si falla pasa a Mistral → Inkling → Claude/DeepSeek → reglas.
- **Arreglos que se verifican solos.** El cambio de código lo hace una regla, no el modelo, así que es predecible. Antes de abrir el PR, Vigía vuelve a patrullar el repo con el cambio aplicado: el hallazgo tiene que desaparecer y no puede aparecer ninguno nuevo. El PR va en una rama propia y nunca toca `main`: lo mergea una persona.
- **Un auditor que el PR no puede cambiar.** El check de cada PR usa la copia de Vigía de la rama base, así un PR no puede desactivar a su propio auditor.
- **150 tests** (`npm test`).

## Qué funciona hoy y qué no

| Pieza | Estado |
|---|---|
| Detector de RUT, CPF, SSN, DNI/NIE y tarjetas, con dígito verificador | Funciona, con tests |
| Guardia en Claude Code | **Probada en vivo:** frena el mensaje, niega el `curl` y el WebFetch con el dato y enmascara lo que se escribe en archivos |
| Agente de fondo (`vigia agent`) | **Probado en vivo con Mistral, Croma y GitHub.** Un envío frenado abre issue en segundos (issue #10) y el bloqueo muestra su link. Tres bloqueos seguidos en la misma sesión también abren uno (issue #3) |
| PR automático con el arreglo (`vigia arreglar`, y el agente en cada patrulla) | **Probado en GitHub:** PRs #13 (log), #14 (CSV) y #15 (contraseña), cada uno con `Closes #` a su issue. Los permisos del agente no se arreglan solos: los decide una persona |
| Patrulla de GitHub | Funciona contra un repo real (privado, datos ficticios) |
| Vigía en cada PR (GitHub Action) | **Probado en GitHub:** el PR #1 queda en rojo. Lo que ya estaba en `main` se informa sin bloquear |
| Patrulla diaria que abre issues | Workflow listo (`docs/github/vigia-diaria.yml`). Máximo 5 issues por patrulla, nunca repite uno abierto |
| Citas con Mistral y Croma | **Probadas con las APIs reales.** Croma hoy entrega cortada la Ley 21.719 (sin arts. 34 ter, 34 quáter y 35): Vigía lo dice y cita la copia oficial descargada |
| Multas por hallazgo | Funcionan, con cifras revisadas contra los textos oficiales |
| Registro de IA, expediente y reporte HTML | Funcionan. El formato para Skyward es una propuesta nuestra: Skyward no tiene API pública |
| GitLab | Plantilla en `docs/gitlab/.gitlab-ci.yml`. **No probada en un GitLab real** |
| AWS y Azure, alerta por voz, PDF | **Siguiente paso.** No están construidos |

## Correr la demo

Necesitas Node 20 o más nuevo y, para los sponsors, un `.env` (copia `.env.example` y llena `MISTRAL_API_KEY` y `CROMA_API_KEY`). Sin llaves, Vigía decide con reglas y cita con el corpus descargado.

```powershell
npm install
npm test
npm run build
```

**1. Instala Guardia en el proyecto donde abrirás Claude Code** (escribe los hooks en su `.claude/settings.json`):

```powershell
node dist/vigia.mjs install C:\ruta\al\proyecto
```

Para que Guardia despierte al agente, ese `settings.json` necesita `"env": { "VIGIA_AGENT_URL": "http://127.0.0.1:8787" }`.

**2. Terminal del agente** (déjala abierta):

```powershell
node dist/vigia.mjs agent --port 8787 --repo dueño/repo
```

**3. Revisión antes de que pase el juez.** No cambia nada; dice qué falta y cómo arreglarlo:

```powershell
node dist/vigia.mjs demo --dir C:\ruta\al\proyecto
```

**4. Terminal de la demo:** entra al proyecto, abre `claude` (una sesión nueva para cada demo, porque el agente abre un issue por sesión) y sigue los 3 pasos de [la demo](#demo-en-vivo-en-menos-de-1-minuto).

### Otros comandos

```powershell
node dist/vigia.mjs patrol dueño/repo --empresa "Clínica Andes SpA"   # patrulla un repo (GITHUB_TOKEN o sesión de gh)
node dist/vigia.mjs patrol dueño/repo --issues                         # patrulla y el agente abre issues (y PRs con arreglo) de lo nuevo
node dist/vigia.mjs arreglar dueño/repo                                # un PR verificado por cada hallazgo actual con arreglo seguro (~4 min)
node dist/vigia.mjs registro dueño/repo                                # inventario de IA del repo
node dist/vigia.mjs report                                             # reporte HTML: Guardia + Patrulla
node dist/vigia.mjs expediente <id>                                    # expediente de un hallazgo
node dist/vigia.mjs evidence                                           # lo que frenó Guardia, sin el dato
```

En un PR: `patrol --dir base --repo dueño/repo --commit <sha-base>` y después `patrol --dir head --repo dueño/repo --commit <sha-pr> --ci`. Solo lo nuevo con multa pone el check en rojo. El workflow listo para copiar está en el repo de demo: `.github/workflows/vigia.yml`.

### Detalles del agente

- Escucha en `127.0.0.1` y solo acepta `/evento` y `/patrullar` desde el mismo computador. Para webhooks de GitHub desde afuera, define `VIGIA_WEBHOOK_SECRET` (verifica `X-Hub-Signature-256`).
- Decide con `mistral-small-latest` (`VIGIA_AGENT_MODEL` lo cambia). Con `VIGIA_AGENT_IA=inkling` decide primero con Inkling 2 Mini (`INKLING_API_KEY` e `INKLING_BASE_URL`).
- Lo que decide queda en `.vigia/agente.jsonl`. Sin GitHub, cada acción queda escrita en `.vigia/acciones/`.

### Guardia en Claude Code

| Qué pasa | Qué hace Guardia |
|---|---|
| Pegas un RUT en el chat | Frena el mensaje y te da la versión enmascarada para reenviar |
| El agente intenta mandar el dato fuera (`curl`, WebFetch, MCP) | Niega la acción y le dice al agente por qué y a dónde iba |
| El agente escribe el dato en un archivo | Te muestra la versión enmascarada y te pide confirmar |
| El agente lee un archivo con datos | Le avisa que no los repita |

Cada caso queda en `.vigia/evidence.jsonl` con el tipo de dato, el país, la ley y una huella con sal. Nunca guarda el valor. Si el hook falla, deja pasar la acción para no bloquear el trabajo; con `VIGIA_DEBUG=1` muestra la causa.

## Cómo se decide una cita

1. **La regla** elige el artículo infringido y el tramo de multa. El modelo no decide la multa.
2. **Mistral** busca otros artículos que apliquen y copia la frase exacta.
3. **El verificador** descarta la frase si no está en el artículo, o si es un término suelto.
4. **Croma** confirma que la frase sigue en el texto vigente de la ley. Si la ley cambió, la cita sale marcada para revisar.

## Cómo calcula la multa

Es la multa máxima: la califica la autoridad y la revisa el abogado.

| Ley | Tramo | Máximo |
|---|---|---|
| Ley 21.719 (Chile), art. 35 | Falla de seguridad (34 ter j): grave | 10.000 UTM ≈ $728 M CLP |
| | Confidencialidad de datos sensibles (34 quáter d): gravísima | 20.000 UTM ≈ $1.456 M CLP |
| LGPD (Brasil), art. 52 II | Cualquiera | 2 % de la facturación en Brasil, tope R$ 50 M por infracción |
| GDPR, art. 83.4 / 83.5 | Seguridad / principios y datos sensibles | 10 M€ o 2 % / 20 M€ o 4 %, el mayor |

- La UTM usada es la de diciembre de 2026 según el SII: $72.802.
- La Ley 21.719 se puede exigir desde el 15 de octubre de 2027. Vigía la marca como "exposición futura". La LGPD y el GDPR ya rigen.
- Una mala configuración del agente se califica como riesgo de seguridad (grave), nunca como filtración. Si su severidad es baja o media, no lleva cifra.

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

Todo lo que está en `lib/vigia/`, `scripts/`, `data/laws/` y `demo/` es nuevo, hecho en la hackathon: detector por país, Guardia, agente de fondo, patrulla de GitHub, corpus legal, motor de citas, multas, expediente y reporte.
