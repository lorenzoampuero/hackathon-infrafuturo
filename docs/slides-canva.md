# Slides para Canva · Vigía (6 slides)

Pensadas para hablar encima en 3 minutos, no para leer. Poco texto, letra grande. Al terminar: *Compartir* → "Cualquier persona con el enlace" → *Puede ver*, y pruébalo en una ventana de incógnito. Ese link va en la entrega y en el post.

## Capturas que tienes que tomar antes

1. **Freno del mensaje:** la terminal con `🛡 Vigía frenó tu mensaje: traía 1 RUT. El modelo no lo vio.`
2. **Freno del envío con el link:** `🛡 Vigía frenó el envío: 1 RUT iba a api.ejemplo.com…` y `El agente de Vigía ya abrió el issue #N`.
3. **El issue en GitHub:** título, "Lectura del agente" y el checklist "Qué hacer".
4. **El PR #13:** el diff de una línea (`${paciente.rut}` → `[rut omitido]`) y "Verificado".
5. **La terminal del agente:** `INTENTO DE ENVÍO → ABRE ISSUE` con lo que pensó Mistral.

---

## Slide 1 · Portada

- **Título:** Vigía
- **Frase:** Dale manos a tu agente de IA sin que los datos de tus pacientes salgan de la empresa.
- **Pie:** Track 05 · Infraestructura y Dev Tools · Hack Infra Futuro 2026
- Visual: fondo oscuro, un escudo o una mano con guante.

## Slide 2 · El problema

- **Título:** Un log pegado en el chat. Un `curl` que arma la IA.
- **Texto (3 líneas):**
  - El diagnóstico de María termina en el servidor de un modelo o en una API que nadie revisó.
  - LGPD (Brasil), hoy: hasta **R$ 50 millones** por infracción.
  - Ley 21.719 (Chile), desde 2027: hasta **$1.456 millones**.
- Visual: un chat con un RUT y una flecha hacia "afuera".

## Slide 3 · Qué es Vigía

- **Título:** Un firewall para las herramientas del agente, que conoce la ley.
- **Diagrama de 3 cajas, izquierda a derecha:**
  1. **Guardia:** frena el dato en el mensaje y en cada acción del agente (`curl`, web, MCP).
  2. **Agente de fondo:** decide con Mistral y abre el issue solo.
  3. **Las manos:** abre el PR con el arreglo, verificado. Una persona solo mergea.
- **Pie:** Se instala con un comando: `vigia install`.

## Slide 4 · Funciona (respaldo de la demo)

- **Título:** En vivo, en menos de un minuto.
- Capturas 1, 2 y 3 en fila, con una flecha entre cada una.
- **Pie:** El agente abrió el issue en segundos, sin el dato.

## Slide 5 · No se queda en avisar

- **Título:** De "te aviso" a "ya lo arreglé, revísalo".
- Captura 4 (el PR #13), grande.
- **Texto:** 3 PRs reales: el log con RUT, el CSV de pacientes y la contraseña escrita. Cada uno verificado: Vigía vuelve a revisar el repo y el problema desaparece.

## Slide 6 · Por qué no es trivial, y cierre

- **Título:** La IA no decide la multa ni escribe el arreglo.
- **3 puntos:**
  - Tres puntos del ciclo del agente; entiende comandos en Bash y PowerShell.
  - El dato nunca sale, ni hacia nosotros: huella con sal, todo enmascarado.
  - Reglas + Mistral elige la cita + verificador + Croma confirma que está vigente.
- **Cierre grande:** Vigía: tu agente con manos, sin miedo. Se instala el lunes.
- **Pie:** Mistral · Croma · Velum Labs (Inkling)
