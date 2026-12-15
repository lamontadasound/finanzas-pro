// Leads abiertos o perdidos, para la campana (Volver a escribir / Se borran pronto).
import { create } from 'zustand';
import { supabase } from '../lib/supabase';
import type { Lead } from '../lib/soundLeads';

interface Estado { leads: Lead[]; inicio: string | null; pedido: boolean; cargar: (otraVez?: boolean) => Promise<void> }
export const useLeadsAviso = create<Estado>((set, get) => ({
  leads: [], inicio: null, pedido: false,
  cargar: async (otraVez) => {
    if (get().pedido && !otraVez) return;
    set({ pedido: true });
    try {
      const [l, c] = await Promise.all([supabase.from('sound_leads').select('*').eq('eliminado', false).neq('estado', 'convertido'), supabase.from('crm_config').select('activo_desde').limit(1)]);
      if (!l.error) set({ leads: (l.data ?? []) as Lead[], inicio: (c.data?.[0] as { activo_desde: string | null } | undefined)?.activo_desde ?? null });
    } catch { /* sin conexión: la campana sigue con el resto de avisos */ }
  },
}));
