# Clínica Andes — repo de demo para Vigía

Repositorio ficticio con problemas plantados a propósito. Ningún dato corresponde a una persona real: los RUT y el CPF son valores de ejemplo con dígito verificador válido.

La clínica atiende en Santiago y, por telemedicina, a pacientes en São Paulo. Por eso le aplican la Ley 21.719 (exigible desde octubre de 2027) y la LGPD (vigente hoy).

Problemas plantados:

1. `src/agenda.ts` imprime en el log el RUT y el diagnóstico del paciente.
2. `test/fixtures/pacientes_prueba.csv` tiene RUT y un CPF válidos junto a diagnósticos.
3. `.mcp.json` conecta al agente a la base de producción, con la contraseña escrita y el paquete sin versión fija.
4. `.claude/settings.json` salta los permisos del agente y le permite cualquier comando.
