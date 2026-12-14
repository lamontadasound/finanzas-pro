import { useMemo } from 'react';
import { useStore } from '../store/useStore';
import { useAuthStore } from '../store/useAuthStore';
import { resolveLinea } from '../config/resolveLinea';
import { calcularAvisos, type Aviso } from '../lib/avisos';
import { useFacturasPorEvento } from './useFacturasPorEvento';
import { sinCapital } from '../lib/aportaciones';

const m = '/lineas/montada-sound';
/** Avisos de La Montada (vacío si el usuario no ve la línea). */
export function useAvisosMontada(): Aviso[] {
  const ve = useAuthStore((s) => s.canViewLinea('montada_sound'));
  const ingresos = useStore((s) => s.ingresos);
  const gastos = useStore((s) => s.gastos);
  const gastosEvento = useStore((s) => s.gastosEvento);
  const movimientosSocios = useStore((s) => s.movimientosSocios);
  const fpe = useFacturasPorEvento();
  return useMemo(() => {
    if (!ve) return [];
    const ing = sinCapital(ingresos.filter((i) => resolveLinea(i) === 'montada_sound'), movimientosSocios);
    const ids = new Set(ing.map((i) => i.id));
    return calcularAvisos({
      ingresos: ing, gastos: gastos.filter((g) => resolveLinea(g) === 'montada_sound'), gastosEvento: gastosEvento.filter((g) => ids.has(g.ingresoId)),
      hoy: new Date().toISOString().slice(0, 10), facturasDe: fpe.emitidas,
      rutaEventos: `${m}/eventos`, rutaGastos: `${m}/gastos`, rutaGastosEvento: `${m}/gastos-eventos`, rutaPagos: `${m}/pagos`,
    });
  }, [ve, ingresos, gastos, gastosEvento, fpe, movimientosSocios]);
}
