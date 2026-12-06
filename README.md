# Hackathon Infrafuturo — Vigía

Agente de gobernanza de IA y privacidad de datos, para el track **Infraestructura y DevTools** de Hack Infra Futuro (5–6 dic 2026).

Vigía hace dos cosas:

- **Guardia.** Un hook para Claude Code y Codex. Detecta datos personales en tiempo real y los enmascara antes de que lleguen al modelo. Deja evidencia de cada caso.
- **Patrulla.** Revisa cada día GitHub, AWS y la configuración de los agentes (servidores MCP, permisos), siempre en solo lectura. Reporta solo lo que cambió.

Cada hallazgo indica qué ley aplica según el país del dato, cita el artículo, calcula la multa máxima y arma un expediente para Skyward y el abogado.

## Regla de este repo

Este proyecto es independiente de Fencia (fencia.co):

- Los archivos de `lib/` que vienen de Fencia son **copias**. El repo original no se tocó.
- No se usan la base de datos, las cuentas ni las llaves de Fencia.
- Las llaves de los sponsors van en un `.env` local, que nunca se sube (ver `.env.example`).

## Qué se copió de Fencia y para qué

| Archivo copiado | Qué hace | Uso en Vigía |
|---|---|---|
| `lib/agents/runtime/minimize.ts`, `classify.ts`, `paths.ts`, `contract.ts` | Reduce cada evento del hook al mínimo y lo clasifica (mcp, shell, archivo, web) | Base de Guardia |
| `lib/agents/runtime/detections.ts`, `policy.ts` | Detecta conductas de riesgo, como leer un secreto y luego llamar a un host desconocido | Hallazgos de agentes |
| `lib/agents/runtime/installer.ts`, `setup.ts` | Instala los hooks en `~/.claude/settings.json` y `~/.codex/config.toml` sin pisar la config, y también los desinstala | Instalación en una línea |
| `lib/agents/configs.ts`, `posture.ts` | Lee `.mcp.json`, permisos y hooks de los agentes | Patrulla de agentes |
| `lib/discovery/*`, `lib/sources/safe-text.ts`, `types.ts` | Extrae datos de archivos del repo (dependencias de IA, dueños de código) | Patrulla de GitHub |
| `lib/sources/cloud/posture.ts`, `contract.ts` | Reglas de nube: acceso público, sin logs, región fuera de la UE | Patrulla de AWS y Azure |
| `lib/patrol/changes.ts` | Compara dos patrullas: nuevo, sigue abierto, resuelto | "Solo lo que cambió" |
| `lib/core/evidence-verification.ts` | Verifica que la cita exista en la fuente | Freno contra alucinaciones del motor legal |
| `lib/core/compliance-mapping.ts` | Mapea hallazgos a obligaciones | Punto de partida del mapa de leyes |

Se trajeron 5 tests de Fencia que cubren estos módulos. Pendiente: `setup.ts` todavía apunta a la ruta de ingesta de Fencia y debe redirigirse al servidor local de Vigía.

## Qué se agrega nuevo (pensado en la rúbrica)

| Pieza nueva | Qué hace | Sponsor | Criterio de la rúbrica |
|---|---|---|---|
| **1. Detector de identificadores por país** | Valida RUT (módulo 11), CPF, SSN, DNI/NIE, tarjetas (Luhn) y datos de salud. Cada identificador fija la ley: RUT → Ley 21.719, CPF → LGPD, DNI → GDPR | — | Creatividad: nadie elige la ley según el dato encontrado |
| **2. Guardia en vivo** | Hook `PreToolUse` / `UserPromptSubmit` que enmascara el dato antes de que salga hacia el modelo y guarda la evidencia | — | Funcionalidad: se ve en vivo en la demo |
| **3. Patrulla real** | GitHub con token de solo lectura, AWS con el rol `SecurityAudit` y la config de agentes. Diferencia diaria con `changes.ts` | — | Complejidad: conectores reales, no una capa sobre una API |
| **4. Motor legal con citas** | Leyes oficiales cortadas por artículo en Chroma. Mistral elige y cita el artículo con function calling, y `evidence-verification` rechaza citas inventadas. Claude o DeepSeek como respaldo | Chroma, Mistral | Complejidad y confianza |
| **5. Multa por jurisdicción** | Fórmulas por ley: GDPR y AI Act (monto fijo o % de ventas, el mayor), Ley 21.719 (UTM o % de ventas), LGPD (2 %, tope R$ 50M), HIPAA y CCPA (por infracción). Las obligaciones que aún no rigen salen como "exposición futura" con su fecha | — | Impacto: el riesgo se mide en dinero |
| **6. Expediente para Skyward y el abogado** | JSON y PDF con la evidencia enmascarada, la ley, la multa y las preguntas que solo el abogado puede responder | Skyward | Impacto: cierra el ciclo con una persona que decide |
| **7. Alerta por voz** | Lee en voz alta el hallazgo crítico de la mañana | ElevenLabs | Extra de demo |
| **8. CLI `vigia` y panel** | `vigia install`, `vigia patrol`, `vigia report` y una pantalla que lee el JSON real con el diseño del lienzo | — | Funcionalidad de punta a punta |

## Por qué encaja en Infraestructura y DevTools

El brief pide "herramientas o infra que otro equipo instale el lunes". Vigía se instala con un comando y se conecta con permisos de solo lectura. Después corre solo: un hook en el agente y una patrulla diaria. No es un formulario de cumplimiento.

## Demo de 2:30 (qué tiene que funcionar de verdad)

1. `vigia install`: los hooks quedan en Claude Code.
2. Se le pega a Claude Code un log con un RUT real de prueba. Guardia lo enmascara y muestra "Ley 21.719".
3. `vigia patrol` sobre un repo de demo con un log que imprime RUT y un `.mcp.json` con permisos de escritura. Salen los hallazgos con su artículo y su multa.
4. Se abre el expediente que va a Skyward y al abogado.

## Estado

- [x] Copia de los módulos de Fencia (compila, 77 tests pasan)
- [x] Pieza 1: detector de identificadores por país (`lib/vigia/detect/identifiers.ts`)
- [x] Pieza 2: Guardia (`lib/vigia/guardia/`), probada con eventos reales en formato de Claude Code
- [ ] Probar Guardia dentro de Claude Code
- [ ] Piezas nuevas 3 a 8

```powershell
npm install
npm run typecheck
npm test
npm run build
```

## Guardia: cómo se usa

```powershell
node dist/vigia.mjs install C:\ruta\al\proyecto
```

Escribe los hooks en `.claude/settings.json` de ese proyecto, sin tocar la configuración global ni los hooks que ya existan. `uninstall` los quita y `evidence` resume lo registrado.

| Qué pasa en Claude Code | Qué hace Guardia |
|---|---|
| Pegas un RUT en el chat | Bloquea el mensaje antes de que llegue al modelo y te da la versión enmascarada para reenviar |
| El agente intenta enviar el dato fuera (`curl`, WebFetch, una herramienta MCP) | Niega la acción y le explica al agente por qué |
| El agente escribe el dato en un archivo o un log | Te muestra la versión enmascarada y te pide confirmar. Nunca aprueba sola algo que tú tendrías que confirmar |
| El agente lee un archivo con datos (un CSV de pacientes) | Le avisa que no los repita ni los copie a otros lados |

Cada caso queda en `.vigia/evidence.jsonl` con el tipo de dato, el país, la ley y una huella con sal. Nunca guarda el valor. Si algo falla, el hook no bloquea el trabajo (falla abierto); con `VIGIA_DEBUG=1` muestra la causa.

## Fuentes que sostienen el problema

- Ley 21.719 rige desde el 15-oct-2027 (postergada por Ley 21.855): BCN y Garrigues.
- IBM *Cost of a Data Breach 2026*: US$ 4,99M por brecha en promedio.
- GitGuardian 2026: 28,6M secretos expuestos; los commits hechos con Claude Code filtran el doble.
- Multas de GDPR art. 83 y AI Act art. 99: por verificar contra EUR-Lex antes del pitch.
