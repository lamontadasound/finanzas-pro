import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { ConfirmDialog } from './ConfirmDialog';
import { useConfirmStore } from '../../store/useConfirmStore';

afterEach(cleanup);
const ver = (m: string, o?: { title: string; confirmLabel: string }) => { render(<ConfirmDialog />); act(() => useConfirmStore.getState().show(m, () => {}, o)); };

it('cerrar un evento no habla de eliminar', () => {
  ver('¿Cerrar «Boda»? Está todo cobrado.', { title: 'Cerrar evento', confirmLabel: 'Cerrar evento' });
  expect(screen.getByRole('button', { name: 'Cerrar evento' })).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/elimin/i);
});
it('al borrar algo sí avisa de que se elimina', () => {
  ver('¿Eliminar este gasto?');
  expect(screen.getByText('Confirmar eliminación')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Eliminar' }).className).toContain('bg-red-500');
});
