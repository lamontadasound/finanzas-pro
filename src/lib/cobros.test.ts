import { describe, expect, it } from 'vitest';
import { aplicarCobro, cobrosDeIngreso, desglosePendiente, pagosPosibles } from './cobros';
import { cobradoDe, pendienteDe, totalReservasDe } from './contabilidad';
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

describe('La Montada: el importe de reservas y pagos es la base', () => {
  const mercedes = ing({ baseImponible: 4500, importeIVA: 945, total: 5445, estadoPago: 'parcial', tieneReserva: true, reserva: 2250, reservaIncluyeIva: true, fechaCobroReserva: '2026-11-24' });
  const f = { fecha: '2026-12-15', metodo: 'transferencia' as const };
  it('con IVA suma el 21 %; sin IVA se cobra tal cual', () => {
    expect([cobradoDe(mercedes), pendienteDe(mercedes)]).toEqual([2722.5, 2722.5]);
    expect(cobrosDeIngreso(mercedes)[0]).toMatchObject({ base: 2250, iva: 472.5, importe: 2722.5 });
    expect(desglosePendiente(mercedes)).toEqual({ base: 2250, iva: 472.5, total: 2722.5 });
    const sin = { ...mercedes, reservaIncluyeIva: false };
    expect([cobradoDe(sin), pendienteDe(sin)]).toEqual([2250, 3195]);
    expect(cobrosDeIngreso(sin)[0]).toMatchObject({ base: 2250, iva: 0, importe: 2250 });
  });
  it('el pago restante también se escribe en base y cierra el evento justo', () => {
    const p = aplicarCobro(mercedes, { pago: 'resto', importe: 2250, incluyeIva: true, ...f });
    expect(p).toMatchObject({ pagosRecibidos: 2722.5, estadoPago: 'pagado' });
    const c = cobrosDeIngreso({ ...mercedes, ...p });
    expect([c.reduce((a, x) => a + x.base, 0), c.reduce((a, x) => a + x.iva, 0)]).toEqual([4500, 945]);
    expect(() => aplicarCobro(mercedes, { pago: 'resto', importe: 2722.5, incluyeIva: true, ...f })).toThrow(/base, sin IVA/);
  });
  it('un céntimo de redondeo no deja el evento a medias', () => {
    for (let t = 1; t < 400; t++) {
      const base = Math.round(t * 737.37) / 100, i = ing({ baseImponible: base, total: Math.round(base * 121) / 100 });
      const p = aplicarCobro(i, { pago: 'resto', importe: Math.round(i.total / 1.21 * 100) / 100, incluyeIva: true, ...f });
      expect([p.estadoPago, p.pagosRecibidos]).toEqual(['pagado', i.total]);
    }
  });
  it('usa el IVA del evento y no cambia DJ, Real Madrid ni lo antiguo sin indicar', () => {
    expect(totalReservasDe({ ...mercedes, porcentajeIVA: 0 })).toBe(2250);
    expect(totalReservasDe({ ...mercedes, area: 'dj' })).toBe(2250);
    expect(totalReservasDe({ ...mercedes, area: 'dj', lineaNegocio: 'real_madrid' as never })).toBe(2250);
    expect(totalReservasDe({ ...mercedes, reservaIncluyeIva: undefined })).toBe(2250);
  });
});
