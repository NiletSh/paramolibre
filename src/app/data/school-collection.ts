export const LOAN_DAYS = 7;

export function slotLabel(slot?: string | null): string {
  const match = /^Modulo-(.+)-Nivel-(\d+)$/.exec(slot || '');
  if (!match) return slot?.trim() || 'Ubicación por asignar';
  return `Módulo ${match[1]} · Nivel ${match[2]}`;
}
