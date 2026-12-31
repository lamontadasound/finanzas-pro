import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../store/useAuthStore';
import type { TrabajadorGasto } from '../../lib/trabajadores';

/** Trabajadores para elegir en un gasto. Solo administración: el resto recibe la lista vacía. */
export function useTrabajadores(activo = true) {
  const admin = useAuthStore((s) => s.isAdmin());
  const [lista, setLista] = useState<TrabajadorGasto[]>([]);
  useEffect(() => {
    if (!admin || !activo) return;
    let vivo = true;
    void supabase.from('trabajadores').select('id,nombre,relacion,iva,retencion').order('nombre').then(({ data }) => { if (vivo && data) setLista(data as TrabajadorGasto[]); });
    return () => { vivo = false; };
  }, [admin, activo]);
  return lista;
}
