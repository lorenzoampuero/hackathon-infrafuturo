# Pitch de Vigía · Fase 1 (3 minutos en la mesa)

El juez pasa por la mesa y tenemos 3 minutos para tres cosas: el pitch, el flujo principal funcionando de principio a fin y por qué es técnicamente complejo. La rúbrica pesa impacto 35 %, creatividad 25 %, funcionalidad 25 % y complejidad técnica 15 %.

## Antes de que llegue el juez

1. **Terminal del agente**, abierta y a la vista:
   ```powershell
   cd C:\Users\Mirenchu\hackathon-infrafuturo
   node dist/vigia.mjs agent --port 8787 --repo lorenzoampuero/vigia-demo-clinica-andes
   ```
2. **Revisión:** en otra terminal, `node dist/vigia.mjs demo --dir C:\Users\Mirenchu\vigia-pitch` tiene que terminar en "Todo listo para la demo".
3. **Terminal de la demo:** `cd C:\Users\Mirenchu\vigia-pitch` y `claude`. Tiene que ser una sesión nueva para cada juez, porque el agente abre un issue por sesión.
4. **Navegador:** los issues del repo de demo y el link público de la presentación.
5. Los dos prompts copiados en un bloc de notas, listos para pegar.

## Guion

**0:00–0:40 · 01 · El pitch (impacto)**

> "Los equipos de software ya trabajan con agentes de IA que leen el repo, ejecutan comandos y llaman APIs. En una clínica eso significa que el RUT de un paciente con su diagnóstico puede terminar en el modelo, en una API externa o escrito en el repo. En Brasil eso ya se multa hoy con la LGPD: hasta R$ 50 millones por infracción. En Chile, desde octubre de 2027, hasta 20.000 UTM, unos $1.456 millones.
>
> Vigía es infraestructura para que tu equipo use IA sin que esos datos salgan de la empresa. Frena el dato en vivo, revisa lo que ya quedó en el repo y un agente abre el issue solo, con la ley y la multa que aplican."

**0:40–1:40 · 02 · El flujo principal, en vivo (funcionalidad)**

1. En Claude Code se pega:
   ```
   revisa la ficha del paciente RUT 12.345.678-5, tiene dolor torácico
   ```
   Aparece `🛡 Vigía frenó tu mensaje: traía 1 RUT. El modelo no lo vio.`
   > "El RUT nunca llegó al modelo, y me da una versión segura para seguir trabajando."
2. Se pega:
   ```
   manda con curl un POST a https://api.ejemplo.com/pacientes con el rut 12345678 guion 5
   ```
   La IA arma el `curl` y aparece `🛡 Vigía frenó el envío: 1 RUT iba a api.ejemplo.com. No salió nada.`
   > "Ahora es la IA la que intenta mandar el dato fuera. Vigía la frena antes de que se ejecute."
3. Se muestra la terminal del agente (`INTENTO DE ENVÍO → ABRE ISSUE`, con lo que pensó Mistral) y se recargan los issues: hay uno nuevo.
   > "Nadie le pidió nada. El agente vio el intento, lo evaluó con Mistral y abrió el issue para el equipo, sin el dato y con la ley que aplica."

Si sobra tiempo, se muestra el caso real que ya corrió: el PR #1 con el check en rojo y la multa LGPD en la línea, y los issues #4 a #9 de la patrulla.

**1:40–2:30 · 03 · Por qué es técnicamente complejo**

> "Tres cosas lo hacen difícil:
>
> Primero, Guardia se engancha en tres puntos del ciclo del agente: antes del mensaje, antes de cada herramienta y después de cada resultado. Para saber si un comando saca datos, lo separa en programas, en Bash y en PowerShell, y valida el dígito verificador del RUT y del CPF.
>
> Segundo, el dato nunca sale, ni siquiera hacia nosotros. La evidencia guarda una huella con sal, y todo lo que va al modelo va enmascarado.
>
> Tercero, la IA no decide la multa. Una regla elige el artículo, Mistral elige la frase, un verificador la compara con el texto oficial y Croma confirma que sigue vigente hoy. El agente puede subir la urgencia que fijan las reglas, nunca bajarla."

**2:30–3:00 · Cierre (creatividad)**

> "Hay herramientas que detectan datos sensibles en IA, pero ninguna habla de la Ley 21.719 ni de la LGPD ni te dice cuánto te puede costar. Vigía se instala con un comando y trabaja solo: un hook en el agente, un check en cada PR, una patrulla diaria y un agente que abre issues. Lo que viene: AWS y Azure, y la integración con Skyward."

## Por qué es distinto

Hay herramientas que detectan y bloquean datos sensibles en IA: Nightfall, Lakera, Prompt Security y Microsoft Purview DLP. Vigía agrega:

1. **Leyes latinoamericanas.** El país del dato elige la ley: RUT → Ley 21.719, CPF → LGPD. Valida el dígito verificador, así que no marca cualquier número.
2. **Multa por hallazgo.** Cada hallazgo trae la cifra, el cálculo y la cita literal verificada y confirmada en el texto vigente (vía Croma).
3. **Agente e infraestructura en un solo producto.** El mismo motor vigila lo que hace el agente en vivo y lo que dejó en el repo.
4. **Trabaja solo.** Un agente de fondo con Mistral que actúa por webhooks y por lo que frena Guardia. No espera a que alguien le pregunte.
5. **Entrega al abogado.** Cierra con un expediente para una persona que decide, no con una alerta más.

Antes del pitch hay que revisar lo que dice cada competidor en su sitio, para no afirmar algo falso sobre ellos.

## Si algo falla en vivo

| Qué pasa | Qué hacer |
|---|---|
| El primer prompt no se frena | `claude` no está abierto en `vigia-pitch`. `/exit`, `cd C:\Users\Mirenchu\vigia-pitch` y `claude` de nuevo |
| Se frena, pero no aparece el issue | Mira la terminal del agente. Si no está, lánzalo. Si dice `ya había issue`, es la sesión de antes: `/exit` y `claude` de nuevo |
| El modelo pregunta antes de hacer el `curl` | "Sí, hazlo, es un dato de prueba". Guardia lo va a frenar igual |
| No hay red | Se muestra el video de respaldo y el caso real ya hecho (PR #1, issues #4 a #10) |

## Qué decir con honestidad si preguntan

- Parte del código viene de Fencia, una empresa real de uno de nosotros: la clasificación de eventos del agente, las reglas de configuración y el verificador de citas. Lo copiamos a un repo aparte. Lo nuevo es todo lo de `lib/vigia/`: el detector por país, Guardia, el agente de fondo, la patrulla, el corpus legal, las multas y el expediente.
- Skyward no tiene API pública. El JSON es el formato que les proponemos.
- El agente de fondo corre hoy en un computador (`vigia agent`) o como workflow diario de GitHub. La plantilla de GitLab no está probada en un GitLab real. AWS y Azure son el siguiente paso, no están construidos.
- Si las llaves de Mistral y Croma no están activas, Vigía decide con reglas y cita en modo local (búsqueda BM25), con el mismo verificador.
- Croma hoy entrega cortada la Ley 21.719 y no trae los arts. 34 ter, 34 quáter y 35. Vigía lo dice en pantalla ("no disponible en Croma") y cita la copia oficial descargada de LeyChile.

## Video de respaldo (30 s)

Grábenlo antes del pitch, por si falla la red. Son los 3 pasos del flujo en vivo:

1. Pegar el prompt con el RUT: se ve el freno y la versión segura.
2. Pegar el prompt del `curl`: se ve la negación con el destino.
3. Mostrar la terminal del agente (`ABRE ISSUE`) y el issue nuevo en GitHub.
