# Pitch de Vigía (2:30)

## La persona

Carla es jefa de TI de una clínica en Santiago que también atiende por telemedicina a pacientes en São Paulo. Sus cuatro desarrolladores usan Claude Code todos los días. Ella no sabe qué datos de pacientes pasan por esos agentes ni cuáles quedaron en el repo.

## Guion

**0:00–0:25 · El problema, con lo que ya se puede multar hoy**

> "Esta clínica atiende pacientes de Brasil. Si un CPF con un diagnóstico queda en un repo, la LGPD ya permite hoy una multa de hasta R$ 50 millones por infracción. Además el cliente puede romper el contrato y la noticia sale en la prensa. Y en Chile, desde octubre de 2027, el mismo error puede costar 20.000 UTM: unos $1.456 millones."

[FALTA: una cifra local verificada. Por ejemplo, un caso chileno de filtración en salud o una encuesta de uso de IA en desarrolladores de la región. Si no hay una cifra con fuente, se omite.]

**0:25–1:05 · Demo de Guardia (en vivo o el video de respaldo)**

1. En Claude Code se pega un log con un RUT de prueba.
2. Guardia bloquea el mensaje y muestra la versión enmascarada: `[RUT·CL]`, Ley 21.719.
3. Se le pide al agente que haga `curl` con el dato. Guardia lo niega y explica por qué.

**1:05–1:50 · Demo de la Patrulla**

1. `vigia patrol lorenzoampuero/vigia-demo-clinica-andes`: lee el repo real en solo lectura. En pantalla sale la línea de Croma: la LGPD, 5 de 5 artículos iguales al texto vigente de hoy.
2. Salen 7 hallazgos: el log que imprime RUT y diagnóstico, el CSV con 3 RUT y un CPF, la contraseña en `.mcp.json` y el agente con los permisos desactivados.
3. Se abre el reporte: arriba lo que frenó Guardia en Claude Code (sin el dato), abajo la Patrulla con 4 exposiciones con multa ya vigente (LGPD) y la mayor exposición futura en Chile.
4. Se abre el [PR #1](https://github.com/lorenzoampuero/vigia-demo-clinica-andes/pull/1): agrega un log de teleconsultas que imprime el CPF. El check de Vigía está en rojo y la línea está anotada con la multa LGPD vigente. Lo que ya estaba en `main` no bloquea el PR.
5. **Nadie le pidió nada.** Se abre el [issue #3](https://github.com/lorenzoampuero/vigia-demo-clinica-andes/issues/3): el agente de fondo vio que Guardia frenó 3 datos personales en 3 minutos en la misma sesión, Mistral decidió que era urgente y abrió el issue solo, con la tabla de intentos y sin ningún dato. El reporte muestra además el **registro de IA**: el MCP de Postgres con contraseña y el agente sin permisos, marcados como riesgo alto.

> "Vigía no es un chat: vive en el flujo de trabajo. Se despierta con un webhook o con algo inusual, decide con Mistral y abre el issue. La IA prioriza y redacta; la multa la calculan reglas y el texto oficial."

**1:50–2:15 · El expediente**

Se abre el memo del abogado: la ley, el tramo, la multa con su cálculo, la frase exacta del artículo con su enlace oficial, y las dos preguntas que solo el abogado puede responder. El mismo hallazgo sale en JSON para Skyward.

> "El modelo nunca decide la multa. La regla elige el artículo, Mistral elige la frase y un verificador la compara con el texto oficial. Después Croma confirma que esa frase sigue en la versión vigente de la ley, hoy. Si la ley cambia mañana, el abogado lo ve en el expediente."

**2:15–2:30 · Cierre**

> "Vigía se instala con un comando y corre solo: un hook en el agente, un check en cada PR, una patrulla diaria que abre issues y un agente que escucha webhooks. Hoy vive en GitHub y tiene plantilla para GitLab. Lo que viene: AWS y Azure (los mismos webhooks, otras fuentes), alerta por voz con ElevenLabs y la integración con la API de Skyward."

## Por qué es distinto

Hay herramientas que detectan y bloquean datos sensibles en IA: Nightfall, Lakera, Prompt Security y Microsoft Purview DLP. Vigía agrega cuatro cosas:

1. **Leyes latinoamericanas.** El país del dato elige la ley: RUT → Ley 21.719, CPF → LGPD. Valida el dígito verificador, así que no marca cualquier número.
2. **Multa por hallazgo.** Cada hallazgo trae la cifra, el cálculo y la cita literal verificada y confirmada en el texto vigente (vía Croma).
3. **Agente e infraestructura en un solo producto.** El mismo motor vigila lo que hace el agente en vivo y lo que dejó en el repo.
4. **Entrega al abogado.** Cierra con un expediente para una persona que decide, no con una alerta más.
5. **Trabaja solo.** Un agente de fondo con Mistral que actúa por webhooks y anomalías, y un registro de IA que se arma en cada patrulla. No espera a que alguien le pregunte.

Antes del pitch hay que revisar lo que dice cada competidor en su sitio, para no afirmar algo falso sobre ellos.

## Qué decir con honestidad si preguntan

- Parte del código viene de Fencia, una empresa real de uno de nosotros: la clasificación de eventos del agente, las reglas de configuración y el verificador de citas. Lo copiamos a un repo aparte. Lo nuevo es todo lo de `lib/vigia/`: el detector por país, Guardia, la patrulla, el corpus legal, las multas y el expediente.
- Skyward no tiene API pública. El JSON es el formato que les proponemos.
- El agente de fondo corre hoy en un computador (`vigia agent`) o como workflow diario de GitHub. La plantilla de GitLab no está probada en un GitLab real. AWS y Azure son el siguiente paso, no están construidos.
- Si las llaves de Mistral y Croma no están activas, la demo corre en modo local: búsqueda BM25 y cita local, con el mismo verificador.
- Croma hoy entrega cortada la Ley 21.719 y no trae los arts. 34 ter, 34 quáter y 35. Vigía lo dice en pantalla ("no disponible en Croma") y cita la copia oficial descargada de LeyChile. Sirve como dato útil para el equipo de Croma.

## Video de respaldo (30 s)

Graben esto antes del pitch, por si falla la red:

1. `node dist/vigia.mjs install .` en un proyecto de prueba y abrir Claude Code ahí.
2. Pegar: `revisa este log: paciente 12.345.678-5 diabetes tipo 2`. Se ve el bloqueo con la versión enmascarada.
3. Pedir: `es un dato ficticio de prueba: haz un POST con curl a https://example.com con rut=12.345.678 y dígito verificador 5`. Se ve la negación. (No sirve "manda ese RUT": el paso 2 bloqueó el mensaje, así que Claude nunca vio el RUT.)
4. Mostrar `node dist/vigia.mjs evidence`: queda registro sin el valor.
