import { describe, expect, it } from 'vitest';
import { aplicarCobro, cobrosDeIngreso, pagosPosibles } from './cobros';
import type { Ingreso } from '../types';

const ing = (p: Partial<Ingreso>): Ingreso => ({
  id: 'i', area: 'montada', concepto: 'Boda', cliente: 'Ana', empresa: false, tipoEvento: 'Boda',
  fechaEvento: '2028-06-10', baseImponible: 1000, porcentajeIVA: 21, importeIVA: 210, total: 1210,
  metodoPago: 'transferencia', estadoPago: 'pendiente', pagosRecibidos: 0, facturaEmitida: false, createdAt: '', ...p,
});

describe('cobros por fecha de cobro', () => {
  it('una reserva de un evento de 2028 cobrada en 2026 cuenta en 2026', () => {
    const c = cobrosDeIngreso(ing({ tieneReserva: true, reserva: 300, fechaCobroReserva: '2026-03-15' }));
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ fecha: '2026-03-15', importe: 300, tipo: 'Reserva', sinFecha: false });
  });
  it('separa dos reservas y el resto cuando está pagado, sumando el total', () => {
    const c = cobrosDeIngreso(ing({
      estadoPago: 'pagado', fechaPago: '2028-06-12', tieneReserva: true, numeroReservas: 2,
      reserva: 300, fechaCobroReserva: '2026-03-15', reserva2: 200, fechaCobroReserva2: '2027-01-10',
    }));
    expect(c.map((x) => [x.tipo, x.fecha, x.importe])).toEqual([
      ['Reserva', '2026-03-15', 300], ['Segunda reserva', '2027-01-10', 200], ['Resto del pago', '2028-06-12', 710],
    ]);
  });
  it('sin fecha de cobro usa la del evento y lo marca', () => {
    const c = cobrosDeIngreso(ing({ estadoPago: 'pagado', fechaEvento: '2026-05-01' }));
    expect(c[0]).toMatchObject({ tipo: 'Pago completo', fecha: '2026-05-01', sinFecha: true, importe: 1210 });
  });
  it('ignora cancelados, presupuestos y lo no cobrado', () => {
    expect(cobrosDeIngreso(ing({ estadoPago: 'cancelado', pagosRecibidos: 100 }))).toEqual([]);
    expect(cobrosDeIngreso(ing({ estadoPago: 'presupuesto' }))).toEqual([]);
    expect(cobrosDeIngreso(ing({}))).toEqual([]);
  });
  it('un pago parcial se registra como tal', () => {
    const c = cobrosDeIngreso(ing({ estadoPago: 'parcial', pagosRecibidos: 400, fechaPago: '2026-09-01' }));
    expect(c[0]).toMatchObject({ tipo: 'Pago parcial', importe: 400, fecha: '2026-09-01' });
  });
});

describe('apuntar un cobro', () => {
  const f = { fecha: '2026-12-15', metodo: 'bizum' as const };
  it('reserva, segunda reserva y resto, sin tocar lo anterior', () => {
    const a = { ...ing({}), ...aplicarCobro(ing({}), { pago: 'reserva', importe: 300, ...f }) };
    expect([a.reserva, a.fechaCobroReserva, a.metodoPagoReserva, a.estadoPago]).toEqual([300, '2026-12-15', 'bizum', 'parcial']);
    expect(pagosPosibles(a)).toEqual(['reserva2', 'resto']);
    const b = { ...a, ...aplicarCobro(a, { pago: 'reserva2', importe: 200, ...f }) };
    expect([b.reserva, b.reserva2, b.numeroReservas, b.estadoPago]).toEqual([300, 200, 2, 'parcial']);
    const c = { ...b, ...aplicarCobro(b, { pago: 'resto', importe: 710, ...f }) };
    expect([c.pagosRecibidos, c.estadoPago]).toEqual([710, 'pagado']);
    expect(cobrosDeIngreso(c).map((x) => x.importe)).toEqual([300, 200, 710]);
  });
  it('no deja cobrar de más, repetir la reserva ni cobrar lo ya pagado', () => {
    expect(() => aplicarCobro(ing({}), { pago: 'resto', importe: 1300, ...f })).toThrow(/Revisa el importe/);
    expect(() => aplicarCobro(ing({ tieneReserva: true, reserva: 100 }), { pago: 'reserva', importe: 50, ...f })).toThrow(/ya está apuntada/);
    expect(() => aplicarCobro(ing({ estadoPago: 'pagado' }), { pago: 'resto', importe: 10, ...f })).toThrow(/cobrado del todo/);
    expect(() => aplicarCobro(ing({}), { pago: 'resto', importe: 0, ...f })).toThrow(/mayor que 0/);
  });
});
