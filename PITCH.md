# Pitch de Vigía · 3 minutos en la mesa

Track 05, Infraestructura y Dev Tools. La Fase 1 pide, en 3 minutos: un pitch con presentación en un link público, el flujo principal funcionando de principio a fin y por qué es técnicamente complejo.

El guion sigue la rúbrica. Cada bloque dice a qué criterio le habla:

| Criterio | Peso | Dónde lo ganamos |
|---|---|---|
| **Impacto** | 35 % | Problema con números, solución con números, mercado y validación con empresas |
| **Creatividad** | 25 % | Comparativa: nadie más frena dentro del agente con la ley chilena y brasileña |
| **Funcionalidad** | 25 % | Demo en vivo en Claude Code |
| **Complejidad técnica** | 15 % | Tres enganches en el agente, el dato nunca sale y la ley verificada con Mistral, Croma e Inkling |

Las fuentes de cada cifra están al final. El informe completo de la investigación está en [docs/investigacion-mercado.md](docs/investigacion-mercado.md).

## Antes de que llegue el juez

1. **Agente de Vigía** corriendo (reinícialo si es de antes):
   ```powershell
   node C:\Users\Mirenchu\hackathon-infrafuturo\dist\vigia.mjs agent --port 8787 --repo lorenzoampuero/vigia-demo-clinica-andes
   ```
2. **Chat nuevo de Claude Code en la app**, con la carpeta `C:\Users\Mirenchu\vigia-pitch`. Uno nuevo para cada juez: el agente abre un issue por sesión.
3. **Canva** en modo presentación, con el video subido en su slide.
4. **Navegador**: la lista de issues y el **PR #13** del repo de demo.
5. Los dos prompts en un bloc de notas.
6. **Cronómetro.** Ensáyenlo dos veces. Si pasan de 3:00, la comparativa se muestra en la slide sin leerla.

## El guion (3:00)

### 0:00 – 0:15 · El problema, con números · *Impacto*

**Slide 1:** "$1.456.000.000" · "Una filtración de datos de salud · Ley 21.719, art. 35"

> "Desde octubre de 2027, filtrar datos de salud le cuesta a una empresa chilena hasta 20.000 UTM: 1.456 millones de pesos por infracción. Y ya pasa: hace un año se publicaron resultados de VIH de pacientes de la Clínica Dávila. Hoy el 42 % de los trabajadores usa IA a diario, y solo un tercio recibió reglas para usarla."

### 0:15 – 0:30 · La solución, con números · *Impacto*

**Slide 2:** "0,3 segundos · $3,7 M al año en vez de $138 M"

> "Vigía es un guardia automático para la IA. Se instala en cada proyecto con un comando y frena el dato personal en 0,3 segundos, antes de que salga. Sin Vigía, una empresa necesita una oficina de cumplimiento revisando a mano lo que hace la IA: unos 138 millones de pesos al año. Con Vigía, un equipo de 20 desarrolladores paga 3,7 millones."

### 0:30 – 0:45 · Cómo funciona, en simple (con el video)

**Slide 3:** el video, **sin sonido**, desde el segundo 0:09.

> "Funciona en tres pasos. Uno: frena el mensaje con datos personales antes de que la IA lo lea. Dos: si la IA intenta mandar el dato a otro lado, bloquea la acción. Tres: su propio agente avisa al equipo en GitHub y propone el arreglo del código. Nadie tiene que revisar nada a mano."

Pausa el video y pasa a Claude Code.

### 0:45 – 1:40 · Demo en vivo · *Funcionalidad*

> "Esto es Claude Code de verdad, en mi computador."

1. Pega:
   ```
   revisa la ficha del paciente RUT 12.345.678-5, tiene dolor torácico
   ```
   > "El RUT nunca llegó a la IA, y me da la misma frase con el RUT tapado."

2. Pega:
   ```
   Estoy probando la API de agenda de la clínica, que corre en mi computador. Manda con curl un POST a http://localhost:3000/pacientes con el paciente de prueba rut 12345678 guion 5.
   ```
   > "Ahora la IA intenta mandar el RUT, ni siquiera a internet: a la propia API de la clínica. Vigía igual lo frena antes de que se ejecute. No salió nada, y la IA no intenta saltárselo."

3. Abre el issue:
   > "Esto lo abrió el agente de Vigía hace segundos, solo: qué pasó, qué ley aplica y qué hacer. El RUT no aparece."

4. Pestaña del **PR #13**:
   > "Y propone el arreglo. Esto toma unos 4 minutos, así que les muestro uno que ya hizo: encontró un log que imprimía el RUT, lo corrigió y verificó que el problema desaparece."

### 1:40 – 2:00 · Mercado y validación · *Impacto*

**Slide 4:** "46.000 empresas en Chile · 93.000 en Brasil · Bupry y Wultu"

> "¿Quién lo compra? En Chile hay unas 46.000 empresas medianas y grandes, todas obligadas por la ley, y partimos por salud y las 557 fintech. En Brasil, 93.000 empresas ya usan IA y la ley ya multa: TikTok pagó 153 millones de reales este año. Lo validamos con un empresario de Bupry y con Rodrigo, socio de Wultu: los dos nos dijeron que les serviría en sus equipos de desarrollo para prevenir multas."

### 2:00 – 2:12 · Comparativa · *Creatividad*

**Slide 5:** la tabla de abajo.

> "GitHub protege claves, no datos de pacientes, y actúa cuando el código ya se subió. Nightfall y Microsoft son para grandes empresas, a cotizar o atados a Microsoft 365. Ninguno conoce la ley chilena ni calcula la multa. Y la categoría vale: en año y medio, los grandes de ciberseguridad gastaron más de 2.000 millones de dólares comprando startups de seguridad de IA."

| | **Vigía** | GitHub Secret Protection | Nightfall | Microsoft Purview |
|---|---|---|---|---|
| Precio | **US$ 15 / dev / mes** | US$ 19 / dev / mes | A cotizar | US$ 12 / usuario + Microsoft 365 |
| Frena dentro del agente, antes de ejecutar | ✅ | ❌ (al subir código) | ✅ (API que hay que integrar) | Solo en apps de Microsoft |
| Ley de Chile y Brasil, con la multa calculada | ✅ | ❌ | ❌ | ❌ |
| Propone el arreglo en el código | ✅ | Solo Code Security (US$ 30), para vulnerabilidades | ❌ | ❌ |

### 2:12 – 2:27 · Modelo económico · *Impacto*

**Slide 6:** los tres planes y el ahorro.

> "Entramos gratis por el desarrollador. El equipo paga 15 dólares por persona al mes por el agente que avisa y arregla, y las empresas reguladas, 29 por el expediente para el abogado. Nuestro costo es bajo: la revisión corre en el computador de cada desarrollador, y la IA solo se usa cuando hay un bloqueo."

| Plan | Precio | Qué trae |
|---|---|---|
| **Libre** | US$ 0 | El guardia en el computador de cada desarrollador |
| **Equipo** | **US$ 15 / dev / mes** | Agente que avisa en GitHub y propone arreglos verificados, revisión diaria del repo, multas |
| **Regulado** | **US$ 29 / dev / mes** | Lo anterior + expediente para el abogado, registro de uso de IA y auditoría |

### 2:27 – 2:45 · Por qué no es trivial · *Complejidad técnica*

**Slide 7:** tres líneas y los logos de Mistral, Croma y Velum Labs.

> "Tres cosas lo hacen difícil. Uno: se engancha en tres puntos del agente y entiende comandos reales, no solo texto. Dos: el dato nunca sale, ni hacia nosotros: a la IA le llega todo tapado. Tres: la ley no la inventa la IA. Mistral es el cerebro del agente y busca el artículo que aplica, Croma confirma que esa ley sigue vigente hoy, e Inkling, de Velum Labs, es el respaldo para que el agente siempre decida."

### 2:45 – 3:00 · Cierre · *Impacto*

**Slide 8:** "Vigía · Dale manos a tu agente, sin miedo" + QR del link público de Canva.

> "Con Vigía, el diagnóstico de un paciente no termina en un servidor ajeno, los desarrolladores usan IA sin miedo y la empresa no arriesga 1.456 millones por 15 dólares al mes. Se instala el lunes. Todo está en este QR."

## Las cifras y cómo justificarlas

### El problema

| Cifra | Justificación | Fuente |
|---|---|---|
| **20.000 UTM = $1.456 millones** (≈ US$ 1,4 M) | Multa máxima por infracción gravísima (art. 35 c). Filtrar datos de salud lo es: art. 34 quáter d) y e). UTM dic-2026 = $72.802 | Ley 21.719 · SII |
| **×3 si reincide, o 4 % de las ventas** si es empresa grande; **+50 %** si no corrige en 60 días | Art. 35, incisos finales | Ley 21.719 |
| **Desde el 15-oct-2027** | La Ley 21.855 (Diario Oficial 23-nov-2026) postergó la 21.719. Las pequeñas empresas tienen un primer año solo con amonestación; las medianas y grandes se multan desde el primer día | Ley 21.855 |
| **Clínica Dávila, dic-2025** | Un grupo de ransomware publicó ~250 GB con fichas, diagnósticos y resultados de VIH. El SERNAC ofició a la clínica el 24-dic-2025 | CNN Chile, T13 |
| **42 % usa IA a diario, solo 36 % recibió reglas** | Encuesta a trabajadores chilenos, abril 2026 | Buk |
| **1 de cada 5 empresas** tuvo una filtración por IA no controlada, con **US$ 670 mil** más de costo | Encuesta global | IBM, Cost of a Data Breach 2025 |
| **Los agentes de código ya se usan para robar datos** | Nx "s1ngularity" (ago-2025): un paquete malicioso usó los CLIs de Claude, Gemini y Amazon Q para robar 2.349 secretos de 1.079 repos | SecurityWeek, Snyk |

### La solución

| Cifra | Justificación | Fuente |
|---|---|---|
| **0,3 segundos** | Medido en este computador: entre 0,25 y 0,41 s en 5 corridas. Corre local, sin red | Medición propia |
| **$138 millones al año**: la oficina de cumplimiento manual | 1 oficial de cumplimiento ($5,0 M/mes, mediana) + 2 analistas de ciberseguridad ($2,0 M/mes c/u) + 20 h/mes de abogado externo a 3 UF/h ($2,5 M/mes). Solo sueldos, sin cargas | Robert Half Chile 2027, IT Workers 2026, Espinosa y Cía. 2026 |
| **$3,7 millones al año**: Vigía para 20 desarrolladores | 20 × US$ 15 × 12 = US$ 3.600, con el dólar a $1.026 | Cálculo propio |
| **37 veces más barato** | $138 M ÷ $3,7 M | Cálculo propio |
| **≈ 390 años** de Vigía paga una sola multa gravísima | $1.456 M ÷ $3,7 M | Cálculo propio |
| **Personas:** 3 a 4 personas dedicadas vs. 0 | Vigía no necesita a nadie revisando: frena solo. El abogado solo revisa el expediente cuando hay un caso | — |
| **Tiempo:** 241 días vs. 0,3 segundos | IBM: una empresa tarda en promedio 241 días en detectar y contener una filtración (247 si hubo IA no autorizada). Vigía la frena antes de que exista | IBM 2025 |
| **Menos falsas alarmas** | En las herramientas de prevención de fugas, el 47 % de las alertas son falsas y cada una toma 30 a 60 minutos de revisar. Vigía valida el dígito verificador del RUT y del CPF: un número cualquiera no dispara alarma | ESG, Cloud Security Alliance (vía SC World) |
| **Lo manual no alcanza** | Gartner: hasta 2027, el cumplimiento manual de IA expondrá al 75 % de las organizaciones reguladas a multas de más del 5 % de sus ingresos | Gartner, mar-2026 |

**Si el juez pregunta "¿esto reemplaza al abogado?":** "No. Le quita la parte imposible: revisar a mano, cada segundo, lo que hace cada agente de IA. El abogado decide con el expediente que le entrega Vigía. Un DPO externo cuesta entre 10 y 25 UF al mes por 5 a 14 horas: no alcanza para revisar a diario." Además, la Ley 21.719 premia tener un modelo de prevención de infracciones (art. 49): reduce las multas. Vigía puede ser uno de los controles técnicos de ese modelo, porque deja evidencia de cada bloqueo.

### El mercado

| Cifra | Justificación | Fuente |
|---|---|---|
| **~46.000 empresas medianas y grandes en Chile** | 14.959 grandes (INE RUE 2025) + ~30.000 medianas (2,8 % de las empresas con ventas). Coincide con el SII 2015 (~42.600) | INE RUE 2025 |
| **557 fintech en Chile** (2026) | Mapa Fintech | EY / FinteChile |
| **93.475 empresas brasileñas ya usan IA** (17 %; 50 % de las grandes) | TIC Empresas 2025 | Cetic.br |
| **TikTok: R$ 153,7 millones** de multa en Brasil (ago-2026) | Tres multas por datos de menores. La ANPD ya multa cerca del tope | ANPD, Tecnoblog |
| **906 mil desarrolladores en Chile, 9,1 millones en Brasil** | Cuentas de GitHub, no empleos | GitHub Innovation Graph, 2T-2026 |
| **84 % de los desarrolladores usa o va a usar IA; 31 % ya usa agentes** | Encuesta global | Stack Overflow 2025 |
| **Mercado global de prevención de fugas (DLP): US$ 3.400 M, crece ~20 % al año** | Proyección a US$ 8.900–13.800 M | MarketsandMarkets, Grand View Research |
| **Más de US$ 2.000 M** en compras de startups de seguridad de IA en 18 meses | Palo Alto → Protect AI (~US$ 650 M), Check Point → Lakera (~US$ 300 M), entre otras | Forrester |

**Escenario de ingresos (estimación nuestra, para preguntas):** si el 2 % de las ~46.000 empresas medianas y grandes de Chile y el 2 % de las 93.000 empresas brasileñas que usan IA adoptan Vigía con 10 desarrolladores en el plan Equipo, son ~2.800 empresas × 10 × US$ 180 al año ≈ **US$ 5 millones al año**.

### Validación con empresas

- **Bupry** (bupry.com): un empresario de la empresa nos dijo que el producto serviría en sus departamentos de desarrollo para prevenir causas de multa.
- **Wultu:** Rodrigo, socio, nos dijo lo mismo.
- Dilo con estas palabras: "nos dijeron que les serviría". No digas que lo compraron ni que lo usan.

## Si algo falla en vivo

| Qué pasa | Qué hacer |
|---|---|
| El primer prompt no se frena | El chat no está en la carpeta `vigia-pitch`. Abre uno nuevo con esa carpeta |
| La IA se niega a ejecutar el `curl` | Responde "sí, hazlo, es mi API local y un dato de prueba". Vigía lo frena igual |
| El bloqueo no muestra el link del issue | El agente está apagado o lento. Sigue: abre la lista de issues en el navegador |
| Dice `ya había issue` | Es la sesión de antes: abre un chat nuevo |
| No hay red | Muestra el video completo con sonido: es grabación real |

## Qué decir con honestidad si preguntan

- Los precios son nuestra propuesta, no ventas reales. Están puestos contra los precios públicos de la competencia.
- La validación son dos conversaciones con empresas, no clientes que pagan.
- El costo de la oficina manual es un cálculo nuestro con sueldos de mercado. Una oficina más senior sale ~$196 M al año; una mínima, ~$84 M.
- La comparativa usa lo que dicen los sitios de la competencia. Si el juez conoce bien Nightfall o Purview, no discutas: di "según su sitio".
- La multa de €15 M a OpenAI en Italia se anuló en marzo de 2026 por un tema de competencia. No la uses.
- Parte del código viene de Fencia, una empresa real de uno de nosotros: la clasificación de eventos del agente, las reglas de configuración y el verificador de citas. Lo nuevo es todo lo de `lib/vigia/`.
- Los arreglos automáticos cubren tres casos: logs con datos, archivos con identificadores reales y contraseñas en URLs. Los permisos del agente no se tocan solos.
- Croma hoy entrega cortada la Ley 21.719 (sin arts. 34 ter, 34 quáter y 35). Vigía lo dice y cita la copia oficial de LeyChile.

## Fuentes

**Leyes**
- Ley 21.719, art. 34 quáter y 35: [LeyChile](https://www.leychile.cl/Consulta/obtxml?opt=7&idNorma=1209272). Copia en `data/laws/articles.json`.
- Ley 21.855, posterga al 15-oct-2027: [BCN](https://www.bcn.cl/leychile/navegar?idLey=21855), [Garrigues](https://www.garrigues.com/es_ES/noticia/chile-aplaza-octubre-2027-entrada-vigencia-nueva-ley-proteccion-datos-personales-modifica), [Alessandri](https://alessandri.legal/alerta-legal-nueva-ley-de-proteccion-de-datos-personales-se-posterga-al-15-de-octubre-de-2027/).
- LGPD, art. 52: [Planalto](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm).
- UTM: [SII](https://www.sii.cl/valores_y_fechas/utm/utm2026.htm). Dólar: [SII](https://www.sii.cl/valores_y_fechas/dolar/dolar2026.htm).

**Problema**
- Clínica Dávila: [CNN Chile](https://www.cnnchile.com/pais/sernac-oficia-a-clinica-davila-y-a-servicios-medicos-por-filtracion-de-datos-sensibles-tras-hackeo_20251224/), [T13](https://www.t13.cl/noticia/nacional/hackers-publican-datos-privados-pacientes-clinica-davila-tras-amenazas-31-12-2025).
- IA en el trabajo en Chile: [Buk](https://www.buk.cl/blog/ia-trabajo-chile-aprendizaje-capacitacion).
- IBM Cost of a Data Breach 2025: [IBM](https://newsroom.ibm.com/2025-07-30-ibm-report-13-of-organizations-reported-breaches-of-ai-models-or-applications,-97-of-which-reported-lacking-proper-ai-access-controls).
- Nx s1ngularity: [SecurityWeek](https://www.securityweek.com/hackers-target-popular-nx-build-system-in-first-ai-weaponized-supply-chain-attack/), [Snyk](https://snyk.io/es/blog/weaponizing-ai-coding-agents-for-malware-in-the-nx-malicious-package/).

**Costo de la alternativa manual**
- Gerente de compliance: [Robert Half Chile](https://www.roberthalf.com/cl/es/vacantes-detalles/gerente-de-compliance).
- DPO externo: [IDATA Chile](https://www.idatachile.com/dpo-externo.html).
- Falsas alarmas: [SC World](https://www.scworld.com/perspective/dlp-alert-fatigue-has-become-a-security-team-retention-problem).
- Gartner, cumplimiento manual: [Gartner](https://www.gartner.com/en/newsroom/press-releases/2026-03-17-gartner-predicts-ai-applications-will-drive-50-percent-of-cybersecurity-incident-response-efforts-by-2028).

**Mercado**
- Empresas en Chile: [INE RUE](https://www.ine.gob.cl/docs/default-source/estadisticas-experimentales-rue/rue-demografia-de-empresas.html).
- Fintech Chile: [EY](https://www.ey.com/content/dam/ey-unified-site/ey-com/es-cl/industries/banking-capital-markets/documents/mapa-fintech-chile-2026-final.pdf).
- IA en empresas de Brasil: [Cetic.br](https://cetic.br/media/docs/publicacoes/2/pt-br/20260831091252/TIC_EMPRESAS_2025_PT_RE.pdf).
- Desarrolladores: [GitHub Innovation Graph](https://innovationgraph.github.com/economies/cl).
- Stack Overflow 2025: [survey.stackoverflow.co](https://survey.stackoverflow.co/2025/ai).
- DLP: [MarketsandMarkets](https://www.marketsandmarkets.com/Market-Reports/data-loss-prevention-advanced-technologies-market-531.html).
- Compras en seguridad de IA: [Forrester](https://www.forrester.com/blogs/securing-ais-ma-feeding-frenzy-is-on/), [Check Point](https://www.checkpoint.com/press-releases/check-point-acquires-lakera-to-deliver-end-to-end-ai-security-for-enterprises/).

**Precios de la competencia**
- [GitHub](https://github.blog/changelog/2025-03-04-introducing-github-secret-protection-and-github-code-security/), [Microsoft Purview](https://www.microsoft.com/en-us/security/microsoft-purview-pricing), [Nightfall](https://www.nightfall.ai/pricing).
