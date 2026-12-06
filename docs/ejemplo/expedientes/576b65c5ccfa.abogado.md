# Expediente 576b65c5ccfa · Clínica Andes SpA (demo)

**Hallazgo:** 4 identificador(es) personal(es) real(es) en test/fixtures/pacientes_prueba.csv junto a datos de salud
**Dónde:** `lorenzoampuero/vigia-demo-clinica-andes:test/fixtures/pacientes_prueba.csv:2` (commit 3a8989b)
**Detectado:** 2026-12-06 por la patrulla de Vigía
**Evidencia (enmascarada):** `[RUT·CL],CL,Paciente Ficticio Uno,diabetes tipo 2,presencial`

## Exposición máxima por ley

| Ley | Calificación | Multa máxima | Cálculo | Estado |
|---|---|---|---|---|
| Ley 21.719 (Chile) | 34 quáter d) (gravísima) | $1.456.040.000 CLP | 20.000 UTM × $72.802 (art. 35) | exigible desde 2027-10-15 |
| LGPD (Brasil) | art. 46 (segurança) | R$ 50.000.000 | tope de R$ 50 M por infracción (art. 52 II); falta la facturación en Brasil para afinar | vigente |

## Artículos citados (texto oficial, cita verificada)

- **Ley 21.719 (Chile), art. 14 quinquies** (cita verificada; confirmada en el texto vigente vía Croma (datos al 2026-11-04)): «El responsable de datos debe adoptar las medidas necesarias para resguardar el cumplimiento del principio de seguridad establecido en esta ley, considerando el estado actual de la técnica y los costos de aplicación, junto con la naturaleza, alcance, contexto y fines del tratamiento, así como la probabilidad de los riesgos y la gravedad de sus efectos en relación con el tipo de datos tratados.» [fuente](https://www.leychile.cl/Consulta/obtxml?opt=7&idNorma=1209272)
- **Ley 21.719 (Chile), art. 35** (cita verificada; Croma no trae este artículo completo; se cita la copia oficial descargada de la fuente): «c) Las infracciones gravísimas serán sancionadas con multa de hasta 20.000 unidades tributarias mensuales.» [fuente](https://www.leychile.cl/Consulta/obtxml?opt=7&idNorma=1209272)
- **LGPD (Brasil), art. 46** (cita verificada; confirmada en el texto vigente vía Croma (datos al 2026-12-05)): «Os agentes de tratamento devem adotar medidas de segurança, técnicas e administrativas aptas a proteger os dados pessoais de acessos não autorizados e de situações acidentais ou ilícitas de destruição, perda, alteração, comunicação ou qualquer forma de tratamento inadequado ou ilícito.» [fuente](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm)
- **LGPD (Brasil), art. 52** (cita verificada; confirmada en el texto vigente vía Croma (datos al 2026-12-05)): «V - bloqueio dos dados pessoais a que se refere a infração até a sua regularização;» [fuente](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm)
- **Ley 21.719 (Chile), art. 16 bis** (cita verificada; confirmada en el texto vigente vía Croma (datos al 2026-11-04)): «Si se cumple lo dispuesto en el inciso primero del artículo 16, los datos personales relativos a la salud del titular, así como aquéllos relativos al perfil biológico del titular, tales como los datos genéticos, proteómicos o metabólicos, sólo podrán ser tratados para los fines previstos por las leyes especiales en materia sanitaria.» [fuente](https://www.leychile.cl/Consulta/obtxml?opt=7&idNorma=1209272)
- **LGPD (Brasil), art. 11** (cita verificada; confirmada en el texto vigente vía Croma (datos al 2026-12-05)): «I - quando o titular ou seu responsável legal consentir, de forma específica e destacada, para finalidades específicas;» [fuente](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm)
- **LGPD (Brasil), art. 52** (cita verificada; confirmada en el texto vigente vía Croma (datos al 2026-12-05)): «II - multa simples, de até 2% (dois por cento) do faturamento da pessoa jurídica de direito privado, grupo ou conglomerado no Brasil no seu último exercício, excluídos os tributos, limitada, no total, a R$ 50.000.000,00 (cinquenta milhões de reais) por infração;» [fuente](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm)

_Motor: mistral sobre memoria+mistral-embed. Citas descartadas por no estar en el texto oficial: 0._

## Preguntas que solo el abogado puede responder

- ¿La exposición de datos de salud vulnera el deber de confidencialidad sobre datos sensibles (34 quáter d) o solo el deber de seguridad (34 ter j)?
- ¿Aplica la LGPD a este tratamiento (art. 3: datos tratados en Brasil u oferta a personas en Brasil) y corresponde comunicar el incidente a la ANPD y a los titulares (art. 48)?

## Corrección propuesta

1. Reemplazar el dato por un identificador interno o una huella con sal en el log o el archivo.
1. Borrar el dato del historial de git (git filter-repo) y de los sistemas que ya recibieron los logs.
1. Activar Guardia en los agentes del equipo para que no se repita.

> Vigía calcula la exposición máxima que permite la ley. La calificación final la hace la autoridad y la revisa el abogado.
