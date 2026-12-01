vi.mock('@number-flow/react', () => ({ default: ({ value, locales, format }: { value: number; locales?: string; format?: Intl.NumberFormatOptions }) => <span>{new Intl.NumberFormat(locales, format).format(value)}</span> }));
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { MontadaCaja } from './MontadaCaja';

vi.mock('../../store/useAuthStore', () => ({ useAuthStore: (s: (st: unknown) => unknown) => s({ canEditLinea: () => true }) }));
vi.mock('../../store/useConfirmStore', () => ({ useConfirmStore: (s: (st: unknown) => unknown) => s({ show: (_m: string, fn: () => void) => fn() }) }));
vi.mock('../../components/ui/Modal', () => ({ Modal: ({ isOpen, children }: { isOpen: boolean; children: React.ReactNode }) => (isOpen ? <div>{children}</div> : null) }));
vi.mock('framer-motion', async (orig) => ({ ...(await orig<object>()), motion: new Proxy({}, { get: (_t, tag: string) => ({ children, initial: _i, animate: _a, whileHover: _w, transition: _tr, ...p }: Record<string, unknown> & { children?: React.ReactNode }) => { const T = tag as 'div'; return <T {...(p as object)}>{children}</T>; } }) }));
beforeEach(() => localStorage.clear());
afterEach(() => cleanup());

const texto = () => document.body.textContent!.replace(/[\s  ]+/g, ' ');
const campo = (label: RegExp) => screen.getByText(label).closest('label')!.querySelector('input, select') as HTMLInputElement;
const escribe = (label: RegExp, v: string) => fireEvent.change(campo(label), { target: { value: v } });

describe('Caja de La Montada', () => {
  it('pone el dinero, apunta un gasto y calcula lo que queda; y se guarda', () => {
    render(<MontadaCaja />);
    expect(texto()).toContain('Todavía no has puesto el dinero que hay');
    fireEvent.click(screen.getByRole('button', { name: 'Poner dinero que hay' }));
    escribe(/^La Montada \(€\)/, '6000'); escribe(/efectivo \(€\)/, '800'); escribe(/^Casino \(€\)/, '1500'); escribe(/^Instalaciones \(€\)/, '2500');
    expect(texto()).toContain('Total: 10.800,00 €');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Apuntar gasto' }));
    escribe(/En qué se ha gastado/, 'Gasolina'); escribe(/Importe/, '60.5'); escribe(/Sale de/, 'montadaEfectivo');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(texto()).toMatch(/Queda en caja ?10\.739,50 €/);
    expect(texto()).toContain('había 800,00 € − gastado 60,50 €');
    expect(texto()).toContain('La Montada en total (banco + efectivo): 6.739,50 €');
    cleanup(); render(<MontadaCaja />); // al volver a entrar sigue ahí
    expect(texto()).toContain('Gasolina');
  });

  it('no guarda un gasto sin concepto o sin importe', () => {
    render(<MontadaCaja />);
    fireEvent.click(screen.getByRole('button', { name: 'Apuntar gasto' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(screen.getByRole('alert').textContent).toMatch(/en qué/);
    escribe(/En qué se ha gastado/, 'Cables');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(screen.getByRole('alert').textContent).toMatch(/mayor que 0/);
    expect(localStorage.getItem('finanzas:caja-montada:v1')).toBeNull();
  });

  it('borra un gasto', () => {
    localStorage.setItem('finanzas:caja-montada:v1', JSON.stringify({ fechaSaldos: '2026-12-01', saldos: { montada: 100, montadaEfectivo: 0, casino: 0, instalaciones: 0 }, gastos: [{ id: 'g', fecha: '2026-12-02', concepto: 'Cables', cuenta: 'montada', importe: 40 }] }));
    render(<MontadaCaja />);
    expect(texto()).toMatch(/Queda en caja ?60,00 €/);
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Borrar' }));
    expect(texto()).toMatch(/Queda en caja ?100,00 €/);
  });
});
