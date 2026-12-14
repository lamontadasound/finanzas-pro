import { useMemo } from 'react';
import { useStore } from '../store/useStore';
import { useAuthStore } from '../store/useAuthStore';
import { resolveLinea } from '../config/resolveLinea';
import { recordatoriosCierre, type Recordatorio } from '../lib/cierreEvento';
import { sinCapital } from '../lib/aportaciones';
import { diasEntre } from '../lib/caja';
import { useFacturasPorEvento } from './useFacturasPorEvento';

/** Eventos sin cerrar que le tocan al usuario conectado (como responsable o, a los 15 días, a Julia). */
export function useRecordatoriosCierre(): Recordatorio[] {
  const uid = useAuthStore((s) => s.user?.id);
  const ve = useAuthStore((s) => s.canViewLinea('montada_sound'));
  const ingresos = useStore((s) => s.ingresos);
  const gastosEvento = useStore((s) => s.gastosEvento);
  const socios = useStore((s) => s.socios);
  const movs = useStore((s) => s.movimientosSocios);
  const fpe = useFacturasPorEvento();
  return useMemo(() => {
    if (!ve || !uid) return [];
    const socio = socios.find((s) => s.usuarioId === uid && (s.lineaNegocio ?? 'montada_sound') === 'montada_sound');
    const esJulia = !!socio && socio.nombre.trim().toLowerCase() === 'julia';
    return recordatoriosCierre({
      ingresos: sinCapital(ingresos.filter((i) => resolveLinea(i) === 'montada_sound'), movs), gastosEvento,
      facturasDe: (id) => fpe.emitidas(id).length, hoy: new Date().toISOString().slice(0, 10),
      socioUsuario: socio?.id, esJulia, dias: diasEntre,
    });
  }, [ve, uid, ingresos, gastosEvento, socios, movs, fpe]);
}
