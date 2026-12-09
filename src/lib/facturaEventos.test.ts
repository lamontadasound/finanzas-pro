import { describe, expect, it } from 'vitest';
import { parecidoCliente, sugerirEventos, diferenciaFacturado } from './facturaEventos';
import type { Ingreso } from '../types';

const ev = (id: string, cliente: string, baseImponible: number, fechaEvento: string, concepto = 'Evento') => ({ id, cliente, baseImponible, fechaEvento, concepto }) as Ingreso;
describe('facturas y eventos', () => {
  it('compara clientes sin fijarse en S.L., tildes ni mayúsculas', () => {
    expect(parecidoCliente('Sweet Solutions entertainment SL', 'Sweet Solutions')).toBe(1);
    expect(parecidoCliente('MUFG Bank (Europe) N.V., Sucursal en España', 'MUFG Bank')).toBe(1);
    expect(parecidoCliente('Ángel Fernández-Cuevas Ureña', 'angel fernandez')).toBe(1);
    expect(parecidoCliente('Astral', 'Mercedes Benz')).toBe(0);
  });
  it('sugiere primero el evento del mismo cliente e importe', () => {
    const s = sugerirEventos({ cliente: 'Sweet Solutions entertainment SL', baseImponible: 430, fecha: '2026-11-30', fechaEvento: '2026-11-27' }, [
      ev('a', 'Sweet Solutions', 430, '2026-11-27'), ev('b', 'Sweet Solutions', 2000, '2026-03-01'), ev('c', 'Otro', 430, '2026-05-01'), ev('d', 'Nada', 99, '2025-01-01'),
    ]);
    expect(s.map((x) => x.ingreso.id)).toEqual(['a', 'b', 'c']);
    expect(s[0].motivos).toEqual(['mismo cliente', 'mismo importe', 'misma semana']);
  });
  it('diferencia entre facturado y evento', () => {
    expect(diferenciaFacturado({ baseImponible: 1000 }, [{ baseImponible: 500, estado: 'emitida' }, { baseImponible: 500, estado: 'cobrada' }, { baseImponible: 900, estado: 'anulada' }])).toEqual({ facturado: 1000, diferencia: 0 });
    expect(diferenciaFacturado({ baseImponible: 1000 }, [{ baseImponible: 400, estado: 'emitida' }])).toEqual({ facturado: 400, diferencia: -600 });
  });
});
