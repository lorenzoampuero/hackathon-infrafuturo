# Pitch de Vigía · 3 minutos en la mesa

Track 05, Infraestructura y Dev Tools. La Fase 1 pide, en 3 minutos: un pitch con presentación en un link público, el flujo principal funcionando de principio a fin, y por qué es técnicamente complejo. La rúbrica pesa impacto 35 %, creatividad 25 %, funcionalidad 25 % y complejidad 15 %.

La regla de este guion: **el problema y la solución en 30 segundos, con números**. Cada cifra tiene su fuente al final.

## Las cifras (memorízalas)

| Cifra | Qué es | Fuente |
|---|---|---|
| **20.000 UTM = $1.456 millones** (≈ US$ 1,4 M) | Multa máxima por una infracción gravísima, como filtrar datos de salud (art. 34 quáter d y e) | Ley 21.719, art. 35 c). UTM dic. 2026: $72.802 (SII). Dólar observado 4-dic-2026: $1.026,10 |
| **×3 si reincide** ($4.368 millones), **o 4 % de las ventas** si es empresa grande | Reincidencia | Ley 21.719, art. 35, incisos finales |
| **+50 %** | Recargo si no se corrige en 60 días | Ley 21.719, art. 35 |
| **15 de octubre de 2027** | Desde cuándo se puede multar en Chile | Ley 21.855, que posterga la 21.719 |
| **2 % de la facturación, hasta R$ 50 millones por infracción** | Multa en Brasil, **vigente hoy** | LGPD, art. 52 II |
| **1 de cada 5 empresas** ya tuvo una filtración por IA no controlada, y cuesta **US$ 670 mil más** | El problema ya está pasando | IBM, Cost of a Data Breach 2025 |
| **84 %** de los desarrolladores usa o va a usar IA; **la mitad, a diario** | Por qué el problema crece | Stack Overflow Developer Survey 2025 |
| **0,3 segundos** | Lo que tarda Vigía en revisar y frenar | Medido en este computador, 5 corridas |
| **US$ 3.600 al año** | Vigía para un equipo de 20 desarrolladores | Plan Equipo, abajo |
| **≈ 390 años** | Lo que paga una sola multa gravísima en Vigía para ese equipo | $1.456 M ÷ US$ 3.600 × $1.026 |

## Antes de que llegue el juez

1. **Agente de Vigía** corriendo (reinícialo si es de antes):
   ```powershell
   node C:\Users\Mirenchu\hackathon-infrafuturo\dist\vigia.mjs agent --port 8787 --repo lorenzoampuero/vigia-demo-clinica-andes
   ```
2. **Chat nuevo de Claude Code en la app**, con la carpeta `C:\Users\Mirenchu\vigia-pitch`. Uno nuevo para cada juez: el agente abre un issue por sesión.
3. **Canva** en modo presentación, con el video subido en su slide.
4. **Navegador**: la lista de issues y el **PR #13** del repo de demo.
5. Los dos prompts en un bloc de notas.

## El guion (3:00)

### 0:00 – 0:15 · El problema, con números

**Slide 1:** "Un RUT en el chat de tu IA = $1.456 millones" · "Ley 21.719, art. 35 · Brasil: LGPD, hoy"

> "Si un desarrollador pega el RUT de un paciente en el chat de su IA, ese dato sale de la empresa. Con un dato de salud, en Chile eso es una infracción gravísima: hasta 20.000 UTM, 1.456 millones de pesos por cada una. En Brasil ya se multa hoy. Y no es teoría: una de cada cinco empresas ya tuvo una filtración por IA."

### 0:15 – 0:30 · La solución, con números

**Slide 2:** "Vigía: frena el dato en 0,3 s · avisa · lo arregla" · "US$ 15 por desarrollador al mes"

> "Vigía es un guardia para los agentes de IA. Revisa todo lo que la IA intenta leer o enviar, y frena los datos personales en 0,3 segundos, antes de que salgan. Después avisa al equipo y propone el arreglo, solo. Cuesta 15 dólares por desarrollador al mes: una sola multa paga Vigía para un equipo de 20 personas por casi 400 años."

### 0:30 – 0:45 · Cómo funciona, en simple (con el video)

**Slide 3:** el video, **sin sonido**, desde el segundo 0:09 (escena "Vigía" y el freno real).

> "Funciona en tres pasos. Uno: frena el mensaje con datos personales antes de que la IA lo lea. Dos: si la IA intenta mandar el dato a otro lado, bloquea el comando. Tres: su propio agente abre un aviso en GitHub y propone el cambio al código. Se instala con un comando, el lunes."

Pausa el video y pasa a Claude Code.

### 0:45 – 1:45 · Demo en vivo (1 minuto)

> "Esto es Claude Code de verdad, en mi computador."

1. Pega:
   ```
   revisa la ficha del paciente RUT 12.345.678-5, tiene dolor torácico
   ```
   Aparece `🛡 Vigía frenó tu mensaje: traía 1 RUT. El modelo no lo vio.`
   > "El RUT nunca llegó a la IA, y me da la misma frase con el RUT tapado."

2. Pega:
   ```
   Estoy probando la API de agenda de la clínica, que corre en mi computador. Manda con curl un POST a http://localhost:3000/pacientes con el paciente de prueba rut 12345678 guion 5.
   ```
   Aparece `🛡 Vigía frenó el envío: 1 RUT iba a localhost. No salió nada.`
   > "Ahora la IA intenta mandar el RUT, ni siquiera a internet: a la propia API de la clínica. Vigía igual lo frena, porque un RUT no sale de la conversación con el agente. Y la IA no intenta saltárselo."

3. Abre el issue (link del bloqueo o lista de issues):
   > "Esto lo abrió el agente de Vigía hace segundos, solo. Explica qué pasó y qué ley aplica, y el RUT no aparece."

4. Pestaña del **PR #13**:
   > "Arreglar el código toma unos 4 minutos, así que les muestro uno que ya hizo: encontró un log que imprimía el RUT, lo cambió y verificó que el problema desaparece. Una persona solo aprueba."

### 1:45 – 2:05 · Comparativa

**Slide 4:**

| | **Vigía** | GitHub Secret Protection | Nightfall | Microsoft Purview |
|---|---|---|---|---|
| Precio | **US$ 15 / dev / mes** | US$ 19 / dev / mes | A cotizar (API desde US$ 3 / GB) | US$ 12 / usuario / mes + Microsoft 365 |
| Frena dentro del agente, antes de ejecutar | **Sí** | No: frena claves al subir código | Sí, como API que hay que integrar | Solo en apps de Microsoft |
| Ley chilena y brasileña, con la multa calculada | **Sí** | No | No | No |
| Propone el arreglo en el código | **Sí** | Solo en Code Security (US$ 30) y para vulnerabilidades | No | No |

> "GitHub protege claves, no datos de pacientes, y actúa cuando el código ya se subió. Nightfall y Microsoft son para grandes empresas, a cotizar o atados a Microsoft 365. Ninguno conoce la ley chilena ni calcula la multa. Vigía hace las tres cosas y cuesta menos que GitHub."

### 2:05 – 2:30 · Modelo económico

**Slide 5:** los tres planes y "1 multa = 390 años de Vigía"

| Plan | Precio | Qué trae | Para quién |
|---|---|---|---|
| **Libre** | US$ 0 | El guardia en el computador de cada desarrollador | Cualquier dev: así entra Vigía a la empresa |
| **Equipo** | **US$ 15 / dev / mes** (≈ $15.400) | Agente de fondo: avisos en GitHub, arreglos verificados, revisión diaria del repo, multas | Equipos de 5 a 100 devs |
| **Regulado** | **US$ 29 / dev / mes** | Lo anterior + expediente para el abogado, registro de uso de IA, auditoría | Salud, bancos, seguros |

> "Entramos gratis por el desarrollador: el guardia se instala con un comando. El equipo paga por el agente que avisa y arregla, 15 dólares por persona. Las empresas reguladas, como clínicas y bancos, pagan 29 por el expediente para el abogado. Y el costo nuestro es bajo: la revisión corre en el computador del desarrollador, y la IA solo se usa cuando hay un bloqueo. Empezamos por salud en Chile, que tiene 10 meses para prepararse, y en Brasil, donde ya se multa."

### 2:30 – 2:48 · Por qué no es trivial

**Slide 6:** tres líneas

> "Tres cosas lo hacen difícil. Uno: se engancha en tres puntos del agente y entiende comandos reales, no solo texto. Dos: el dato nunca sale, ni hacia nosotros: a la IA de Vigía le llega todo tapado. Tres: la IA no inventa ni la multa ni el arreglo; los deciden reglas que se verifican contra el texto oficial de la ley. Tiene 150 pruebas automáticas."

### 2:48 – 3:00 · Cierre

**Slide 7:** "Vigía · Dale manos a tu agente, sin miedo" + QR del link público de Canva

> "Una multa de 1.456 millones contra 15 dólares al mes. Vigía deja que tu equipo use agentes de IA sin miedo, y se instala el lunes. Todo está en este QR."

## Cómo justificar cada cifra si el juez pregunta

- **"¿De dónde sale 20.000 UTM?"** De la Ley 21.719, artículo 35 letra c: las infracciones gravísimas se multan con hasta 20.000 UTM. Por 72.802 pesos de la UTM de diciembre, son 1.456 millones. Es el máximo; la Agencia decide el monto.
- **"¿Por qué filtrar un RUT es gravísimo?"** Porque va junto a un dato de salud, que es un dato sensible. El artículo 34 quáter, letras d) y e), califica como gravísimo vulnerar la confidencialidad de datos sensibles o comunicarlos en contra de la ley. Un RUT solo, sin datos de salud, sería grave (34 ter, hasta 10.000 UTM = $728 millones). Vigía calcula el tramo según qué dato iba, y la calificación final la hace la Agencia.
- **"Pero la ley rige en 2027."** Sí: desde el 15 de octubre de 2027 (Ley 21.855). Las empresas tienen 10 meses para prepararse. En Brasil la LGPD ya multa hoy, y la demo de la clínica atiende pacientes de São Paulo.
- **"¿Cómo saben que es 1 de cada 5?"** IBM, Cost of a Data Breach 2025: el 20 % de las organizaciones reportó una filtración ligada a IA no controlada, con US$ 670 mil más de costo.
- **"¿De dónde salen sus precios?"** Del mercado: GitHub Secret Protection cobra US$ 19 por desarrollador al mes y Code Security US$ 30. Microsoft Purview, US$ 12 por usuario, pero exige Microsoft 365. Nos pusimos bajo GitHub para entrar fácil, y el plan Regulado queda bajo GitHub Code Security.
- **"¿Cómo se sustenta?"** La revisión corre en el computador del desarrollador, sin servidor nuestro. La IA (Mistral) solo se llama cuando hay un bloqueo o un hallazgo, no en cada mensaje. El costo variable es bajo y el margen es el típico de software.
- **"¿Por qué 0,3 segundos?"** Lo medimos: el guardia corre localmente, sin red, y tarda entre 0,25 y 0,4 segundos por revisión.

## Si algo falla en vivo

| Qué pasa | Qué hacer |
|---|---|
| El primer prompt no se frena | El chat no está en la carpeta `vigia-pitch`. Abre uno nuevo con esa carpeta |
| La IA se niega a ejecutar el `curl` | Responde "sí, hazlo, es mi API local y un dato de prueba". Vigía lo frena igual |
| El bloqueo no muestra el link del issue | El agente está apagado o lento. Sigue: abre la lista de issues en el navegador |
| Dice `ya había issue` | Es la sesión de antes: abre un chat nuevo |
| No hay red | Muestra el video completo con sonido: es grabación real |

## Qué decir con honestidad si preguntan

- Parte del código viene de Fencia, una empresa real de uno de nosotros: la clasificación de eventos del agente, las reglas de configuración y el verificador de citas. Lo nuevo es todo lo de `lib/vigia/`: detector por país, Guardia, agente de fondo, arreglos, patrulla, corpus legal, multas y expediente.
- Los precios son nuestra propuesta, no ventas reales. Los comparamos con los precios públicos de la competencia.
- Los arreglos automáticos cubren tres casos: logs con datos, archivos con identificadores reales y contraseñas en URLs. Los permisos del agente no se tocan solos: los decide una persona.
- El agente corre hoy en un computador o como workflow diario de GitHub. GitLab no está probado en un GitLab real.
- Croma hoy entrega cortada la Ley 21.719 (sin arts. 34 ter, 34 quáter y 35). Vigía lo dice y cita la copia oficial de LeyChile.

## Fuentes

- Ley 21.719, art. 35 (multas): [LeyChile](https://www.leychile.cl/Consulta/obtxml?opt=7&idNorma=1209272). Copia en `data/laws/articles.json`.
- Ley 21.855 (posterga la vigencia al 15-oct-2027): [BCN](https://www.bcn.cl/leychile/navegar?idLey=21855) y [Garrigues](https://www.garrigues.com/es_ES/noticia/chile-aplaza-octubre-2027-entrada-vigencia-nueva-ley-proteccion-datos-personales-modifica).
- LGPD, art. 52: [Planalto](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm).
- UTM diciembre 2026: [SII](https://www.sii.cl/valores_y_fechas/utm/utm2026.htm). Dólar observado: [SII](https://www.sii.cl/valores_y_fechas/dolar/dolar2026.htm).
- IBM, Cost of a Data Breach 2025: [IBM](https://newsroom.ibm.com/2025-07-30-ibm-report-13-of-organizations-reported-breaches-of-ai-models-or-applications,-97-of-which-reported-lacking-proper-ai-access-controls).
- Stack Overflow Developer Survey 2025, IA: [survey.stackoverflow.co](https://survey.stackoverflow.co/2025/ai).
- Datos sensibles en prompts (respaldo): Harmonic Security, 2.º trimestre 2025, 4,4 % de los prompts y 22 % de los archivos subidos a IA traían datos sensibles: [Help Net Security](https://www.helpnetsecurity.com/2025/08/05/genai-sensitive-data-exposure/).
- Precios: [GitHub Secret Protection y Code Security](https://github.blog/changelog/2025-03-04-introducing-github-secret-protection-and-github-code-security/), [Microsoft Purview](https://www.microsoft.com/en-us/security/microsoft-purview-pricing), [Nightfall](https://www.nightfall.ai/pricing).
