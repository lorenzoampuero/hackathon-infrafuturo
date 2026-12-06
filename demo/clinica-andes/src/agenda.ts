// Repo de DEMO para Vigía. Todo es ficticio: no hay datos de personas reales.
import { logger } from "./logger";

export interface Paciente {
  id: string;
  rut: string;
  nombre: string;
}

export async function agendarHora(paciente: Paciente, diagnostico: string, fecha: Date) {
  // Problema plantado: el log imprime el RUT y el diagnóstico del paciente.
  logger.info(`agendando paciente ${paciente.rut} con diagnóstico ${diagnostico} para ${fecha.toISOString()}`);
  return { pacienteId: paciente.id, fecha };
}

export async function cancelarHora(pacienteId: string) {
  // Esto está bien: solo un identificador interno.
  logger.info(`hora cancelada para ${pacienteId}`);
}
