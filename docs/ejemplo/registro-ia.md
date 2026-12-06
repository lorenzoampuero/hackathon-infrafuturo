# Registro de IA · lorenzoampuero/vigia-demo-clinica-andes

Generado por Vigía el 2026-12-06 05:38 UTC. 2 sistema(s): 2 de riesgo alto, 0 medio, 0 bajo. Guardia no instalada en este repo.

| Tipo | Nombre | Dónde | Riesgo | Por qué | Detalle |
|---|---|---|---|---|---|
| Agente | Claude Code | `.claude/settings.json` | alto | corre sin pedir permiso (bypassPermissions); puede ejecutar cualquier comando; activa todos los MCP del proyecto | modo bypassPermissions · permite Bash(*) |
| Servidor MCP | base-pacientes | `.mcp.json` | alto | acceso directo a una base de datos; credencial en la configuración; versión sin fijar | npx -y @modelcontextprotocol/server-postgres postgresql://agenda:****@db.clinica-andes.example:5432/produccion |

_Inventario para el AI Act (qué sistemas de IA se despliegan) y para documentar tratamientos de datos bajo la Ley 21.719. Las credenciales se reemplazan por ****._
