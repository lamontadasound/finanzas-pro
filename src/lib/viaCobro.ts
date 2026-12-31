/** Cómo se cobra en La Montada: transferencia (también tarjeta y bizum antiguos) o papel. */
export type Via = 'transferencia' | 'efectivo' | '';
export const viaDe = (m?: string): Via => (!m ? '' : m === 'efectivo' ? 'efectivo' : 'transferencia');
export const VIAS: { value: Via; label: string }[] = [{ value: 'transferencia', label: 'Transferencia' }, { value: 'efectivo', label: 'Papel' }];
