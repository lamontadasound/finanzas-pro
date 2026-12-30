import { create } from 'zustand';

interface ConfirmState {
  open: boolean;
  title: string;
  confirmLabel: string;
  /** Rojo: solo si borra algo. */
  peligro: boolean;
  message: string;
  onConfirm: (() => void) | null;
  show: (message: string, onConfirm: () => void, options?: {title:string;confirmLabel:string}) => void;
  confirm: () => void;
  cancel: () => void;
}

/** Solo se habla de eliminar cuando se elimina algo; el resto de avisos dicen «Confirmar». */
const textos = (message: string, o?: { title: string; confirmLabel: string }) => {
  const borra = /elimin|borrar/i.test(message);
  return { title: o?.title ?? (borra ? 'Confirmar eliminación' : 'Confirmar'), confirmLabel: o?.confirmLabel ?? (borra ? 'Eliminar' : 'Confirmar'), peligro: !o && borra };
};

export const useConfirmStore = create<ConfirmState>((set, get) => ({
  open: false,
  title: 'Confirmar eliminación',
  confirmLabel: 'Eliminar',
  peligro: true,
  message: '',
  onConfirm: null,
  show: (message, onConfirm, options) => set({ open: true, message, onConfirm, ...textos(message, options) }),
  confirm: () => { get().onConfirm?.(); set({ open: false, onConfirm: null }); },
  cancel: () => set({ open: false, onConfirm: null }),
}));
