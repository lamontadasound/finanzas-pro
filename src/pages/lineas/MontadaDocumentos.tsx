import { PageHeader } from '../../components/kit';
import { Documentos } from '../../components/empresa/Documentos';
import { CATEGORIAS_EMPRESA } from '../../lib/empresaDocs';
import { useAuthStore } from '../../store/useAuthStore';

export function MontadaDocumentos() {
  const subir = useAuthStore((s) => s.canCreateLinea('montada_sound')), borrar = useAuthStore((s) => s.canDeleteLinea('montada_sound'));
  return <div><PageHeader title="Documentos" /><Documentos categorias={CATEGORIAS_EMPRESA} puedeSubir={subir} puedeBorrar={borrar} /></div>;
}
