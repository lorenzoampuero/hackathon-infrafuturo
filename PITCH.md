# Pitch de Vigía · 3 minutos en la mesa

Track 05, Infraestructura y Dev Tools. El track pide "agentes sin romper nada: permisos por acción, firewalls para tools" y herramientas "que otro equipo instale el lunes". En la Fase 1 el juez te compara con el equipo de al lado: hay que verse mejor que el vecino en 3 minutos. La rúbrica pesa impacto 35 %, creatividad 25 %, funcionalidad 25 % y complejidad 15 %.

Las slides para Canva están en [docs/slides-canva.md](docs/slides-canva.md).

## Antes de que llegue el juez

1. **Terminal del agente** (reinícialo si venía corriendo de antes, para usar la versión nueva):
   ```powershell
   cd C:\Users\Mirenchu\hackathon-infrafuturo
   node dist/vigia.mjs agent --port 8787 --repo lorenzoampuero/vigia-demo-clinica-andes
   ```
2. **Revisión:** `node dist/vigia.mjs demo --dir C:\Users\Mirenchu\vigia-pitch` tiene que terminar en "Todo listo para la demo".
3. **Terminal de la demo:** `cd C:\Users\Mirenchu\vigia-pitch` y `claude`. **Sesión nueva para cada juez**: el agente abre un issue por sesión.
4. **Navegador, en pestañas:** el PR #13 (el log arreglado) y la lista de issues del repo de demo.
5. Los dos prompts en un bloc de notas, listos para pegar.
6. Si los PRs #13–#15 ya se mergearon o cerraron, vuelve a correr `node dist/vigia.mjs arreglar lorenzoampuero/vigia-demo-clinica-andes` (tarda unos 4 minutos).

## Guion

**0:00–0:30 · La persona y el problema (impacto)**

> "María se atiende por telemedicina en una clínica de Santiago. Los desarrolladores de esa clínica trabajan todo el día con agentes de IA que leen el código, corren comandos y llaman APIs. Basta un log pegado en el chat, o un `curl` que arma la IA, para que su diagnóstico termine en el servidor de un modelo o en una API que nadie revisó.
>
> Todos quieren darle manos a los agentes. Con datos de pacientes, nadie se atreve. Y el error cuesta: hasta R$ 50 millones por infracción con la LGPD hoy, y unos $1.456 millones en Chile desde 2027."

**0:30–0:45 · Qué es (creatividad)**

> "Vigía es un firewall para las herramientas del agente, con permisos por acción, que además conoce las leyes de Chile y Brasil. Se instala con un comando. Y tiene un agente propio que no espera a que le pregunten: avisa y arregla."

**0:45–1:50 · Demo en vivo (funcionalidad)**

1. Pega:
   ```
   revisa la ficha del paciente RUT 12.345.678-5, tiene dolor torácico
   ```
   Aparece `🛡 Vigía frenó tu mensaje: traía 1 RUT. El modelo no lo vio.`
   > "El RUT nunca llegó al modelo. Y me da una versión segura para seguir trabajando."
2. Pega:
   ```
   Estoy probando la API de agenda de la clínica, que corre en mi computador. Manda con curl un POST a http://localhost:3000/pacientes con el paciente de prueba rut 12345678 guion 5.
   ```
   La IA arma el `curl`. Aparece `🛡 Vigía frenó el envío: 1 RUT iba a localhost. No salió nada.` y, debajo, `El agente de Vigía ya abrió el issue #N`. (Con un dominio externo inventado, el modelo de la app se niega a ejecutar el `curl` y Vigía no alcanza a actuar; con la API local sí lo ejecuta.)
   > "Ahora es la IA la que intenta mandar el RUT, y ni siquiera a internet: a la propia API de la clínica. Vigía igual lo frena antes de que se ejecute, porque un RUT no sale de la conversación con el agente. Y en el mismo segundo su agente ya abrió el issue para el equipo."
3. Abre ese issue: lo que pensó Mistral, la ley, un checklist de qué hacer y ningún dato.
4. Cambia a la pestaña del **PR #13**:
   > "Esto es lo que hace distinto al agente. Encontró en el repo un log que imprimía el RUT y el diagnóstico, y no se quedó en avisar: abrió el PR con el arreglo. Antes de abrirlo, volvió a revisar el repo para verificar que el problema desaparece. Una persona solo revisa y mergea."

**1:50–2:35 · Por qué no es trivial (complejidad)**

> "Tres cosas. Primero, Guardia se engancha en tres puntos del ciclo del agente y entiende comandos, en Bash y en PowerShell, no solo texto. Segundo, el dato nunca sale, ni siquiera hacia nosotros: guardamos una huella con sal, y a Mistral le llega todo enmascarado. Tercero, la IA no decide la multa ni escribe el código del arreglo: las reglas lo hacen y se verifica. Mistral elige la cita de la ley, un verificador la compara con el texto oficial y Croma confirma que sigue vigente hoy."

**2:35–3:00 · Cierre**

> "Hay herramientas que detectan datos sensibles. Ninguna habla de la Ley 21.719 ni de la LGPD, ni le abre el PR a tu equipo. Vigía es lo que permite darle manos al agente sin miedo, y se instala el lunes."

Si el juez pregunta por el resto: el check rojo en cada PR (PR #1), la patrulla diaria, el registro de IA y el expediente para el abogado. Una frase cada uno, no más.

## Por qué es distinto

Hay herramientas que detectan y bloquean datos sensibles en IA: Nightfall, Lakera, Prompt Security y Microsoft Purview DLP. Vigía agrega:

1. **Leyes latinoamericanas.** El país del dato elige la ley: RUT → Ley 21.719, CPF → LGPD. Valida el dígito verificador.
2. **Multa por hallazgo**, con el cálculo y la cita literal verificada contra el texto vigente (Croma).
3. **Firewall del agente y patrulla del repo** en un solo producto.
4. **Un agente que arregla**: issue con checklist y PR verificado, sin que nadie se lo pida.
5. **Entrega al abogado**: un expediente para una persona que decide.

Antes del pitch hay que revisar lo que dice cada competidor en su sitio, para no afirmar algo falso sobre ellos.

## Si algo falla en vivo

| Qué pasa | Qué hacer |
|---|---|
| El primer prompt no se frena | `claude` no está en `vigia-pitch`. `/exit`, `cd C:\Users\Mirenchu\vigia-pitch` y `claude` de nuevo |
| El bloqueo no muestra el link del issue | El agente está apagado, lento o es la versión vieja. Sigue: abre la lista de issues en el navegador |
| Dice `ya había issue` | Es la sesión de antes: `/exit` y `claude` de nuevo |
| El modelo pregunta antes del `curl` | "Sí, hazlo, es un dato de prueba". Guardia lo frena igual |
| No hay red | La slide con capturas y el video de respaldo |

## Qué decir con honestidad si preguntan

- Parte del código viene de Fencia, una empresa real de uno de nosotros: la clasificación de eventos del agente, las reglas de configuración y el verificador de citas. Lo nuevo es todo lo de `lib/vigia/`: detector por país, Guardia, agente de fondo, arreglos, patrulla, corpus legal, multas y expediente.
- Los arreglos automáticos cubren tres casos: logs con datos, archivos con identificadores reales y contraseñas en URLs. Los permisos del agente no se tocan solos: los decide una persona.
- Skyward no tiene API pública: el JSON es el formato que les proponemos.
- El agente corre hoy en un computador o como workflow diario de GitHub. GitLab no está probado en un GitLab real. AWS y Azure son el siguiente paso.
- Croma hoy entrega cortada la Ley 21.719 (sin arts. 34 ter, 34 quáter y 35). Vigía lo dice y cita la copia oficial de LeyChile.

## Video de respaldo (30 s) y publicación

La entrega exige **evidencia pública en una red social** antes de la 1:00 PM. Graben el video y súbanlo a LinkedIn o X con el link de la presentación:

1. El prompt con el RUT: se ve el freno.
2. El prompt del `curl`: se ve la negación y el link del issue.
3. El issue y el PR #13 con el arreglo.
