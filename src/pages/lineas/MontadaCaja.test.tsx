vi.mock('@number-flow/react', () => ({ default: ({ value, locales, format }: { value: number; locales?: string; format?: Intl.NumberFormatOptions }) => <span>{new Intl.NumberFormat(locales, format).format(value)}</span> }));
import { afterEach, describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { MontadaCaja } from './MontadaCaja';

const mocks = vi.hoisted(() => ({
  insert: vi.fn(),
  desde: null as string | null,
  gastos: [] as unknown[],
  cuentas: [
    { id: 'r', nombre: 'Revolut', tipo: 'banco', iban: null, activa: true, orden: 1 },
    { id: 'b', nombre: 'BBVA', tipo: 'banco', iban: null, activa: true, orden: 2 },
    { id: 'e', nombre: 'Efectivo', tipo: 'efectivo', iban: null, activa: true, orden: 3 },
  ],
  saldos: [
    { id: 's1', cuenta_id: 'r', fecha: '2026-12-07', importe: '1500.50', nota: null, created_by: 'u1', created_at: '2026-12-07T10:00' },
    { id: 's2', cuenta_id: 'b', fecha: '2026-11-20', importe: '3000.00', nota: 'tras la boda', created_by: null, created_at: '2026-11-20T10:00' },
  ],
}));
vi.mock('../../lib/supabase', () => ({ supabase: { from: (t: string) => ({
  select: () => ({ eq: () => ({ order: async () => ({ data: mocks.cuentas, error: null }), eq: () => ({ maybeSingle: async () => ({ data: mocks.desde ? { valor: mocks.desde } : null, error: null }) }) }), order: async () => ({ data: t === 'saldos_caja' ? mocks.saldos : [], error: null }) }),
  insert: (fila: Record<string, unknown>) => { mocks.insert(t, fila); return { select: () => ({ single: async () => ({ data: { id: 'nuevo', created_by: 'u1', created_at: '2026-12-08T12:00', ...fila }, error: null }) }) }; },
}) } }));
vi.mock('../../store/useAuthStore', () => ({ useAuthStore: (s: (st: unknown) => unknown) => s({ canCreateLinea: () => true, canEditLinea: () => true, canDeleteLinea: () => true }) }));
vi.mock('../../store/useStore', () => ({ useStore: (s?: (st: unknown) => unknown) => { const st = { usuarios: [{ id: 'u1', nombre: 'Julia' }], ingresos: [], gastos: mocks.gastos, gastosEvento: [], movimientosSocios: [], socios: [], facturas: [], equipo: [] }; return s ? s(st) : st; } }));
vi.mock('../../store/useConfirmStore', () => ({ useConfirmStore: (s: (st: unknown) => unknown) => s({ show: (_m: string, fn: () => void) => fn() }) }));
vi.mock('../../components/ui/Modal', () => ({ Modal: ({ isOpen, children }: { isOpen: boolean; children: React.ReactNode }) => (isOpen ? <div>{children}</div> : null) }));
vi.mock('framer-motion', async (orig) => ({ ...(await orig<object>()), motion: new Proxy({}, { get: (_t, tag: string) => ({ children, initial: _i, animate: _a, whileHover: _w, transition: _tr, ...p }: Record<string, unknown> & { children?: React.ReactNode }) => { const T = tag as 'div'; return <T {...(p as object)}>{children}</T>; } }) }));
beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-08T12:00:00Z')); });
afterAll(() => vi.useRealTimers());
afterEach(() => { cleanup(); vi.clearAllMocks(); mocks.desde = null; mocks.gastos = []; });
const texto = () => document.body.textContent!.replace(/[\s  ]+/g, ' ');

describe('Caja en la base de datos', () => {
  it('muestra el último saldo de cada cuenta, el total y avisa de las que llevan más de 7 días', async () => {
    render(<MemoryRouter><MontadaCaja /></MemoryRouter>);
    await screen.findAllByText('Revolut');
    expect(texto()).toMatch(/Total en caja ?4\.500,50 €/);
    expect(texto()).toContain('último apunte el 7 dic 2026');
    expect(texto()).toContain('sin apuntar el saldo real: BBVA, Efectivo');
    expect(texto()).toContain('apuntado por Julia');
  });
  it('apunta un saldo en la cuenta elegida', async () => {
    render(<MemoryRouter><MontadaCaja /></MemoryRouter>);
    await screen.findAllByText('Revolut');
    fireEvent.click(screen.getByRole('button', { name: 'Apuntar saldo' }));
    const campo = (t: RegExp) => screen.getByText(t).closest('label')!.querySelector('input, select') as HTMLInputElement;
    fireEvent.change(campo(/^Cuenta$/), { target: { value: 'e' } });
    fireEvent.change(campo(/^Saldo real \(/), { target: { value: '320.4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(mocks.insert).toHaveBeenCalledWith('saldos_caja', { cuenta_id: 'e', fecha: '2026-12-08', importe: 320.4, nota: null }));
    await waitFor(() => expect(texto()).toMatch(/Total en caja ?4\.820,90 €/));
    expect(texto()).toContain('sin apuntar el saldo real: BBVA.');
  });
  it('no guarda sin importe', async () => {
    render(<MemoryRouter><MontadaCaja /></MemoryRouter>);
    await screen.findAllByText('Revolut');
    fireEvent.click(screen.getByRole('button', { name: 'Apuntar saldo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(screen.getByRole('alert').textContent).toMatch(/importe/);
    expect(mocks.insert).not.toHaveBeenCalled();
  });
  it('con la caja calculada resta los pagos posteriores al saldo real y lista los que no tienen cuenta', async () => {
    mocks.desde = '2026-12-01';
    mocks.cuentas[0] = { ...mocks.cuentas[0], metodos: ['transferencia'] } as typeof mocks.cuentas[0];
    mocks.gastos = [
      { id: 'g1', concepto: 'Cables', fecha: '2026-12-08', fechaPago: '2026-12-08', estadoPago: 'pagado', metodoPago: 'transferencia', total: 100.5, baseImponible: 83.06, importeIVA: 17.44, lineaNegocio: 'montada_sound' },
      { id: 'g2', concepto: 'Cinta', fecha: '2026-12-08', fechaPago: '2026-12-08', estadoPago: 'pagado', metodoPago: 'cheque', total: 10, baseImponible: 10, importeIVA: 0, lineaNegocio: 'montada_sound' },
    ];
    render(<MemoryRouter><MontadaCaja /></MemoryRouter>);
    await screen.findAllByText('Revolut');
    expect(texto()).toMatch(/Total en caja \(calculado\) ?1\.400,00 €/);
    expect(texto()).toContain('Sin cuenta · 1');
    expect(texto()).toContain('Cinta');
  });
});
