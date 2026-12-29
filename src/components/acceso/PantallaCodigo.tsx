import { useState } from 'react';
import type { FormEvent } from 'react';
import { useAuthStore } from '../../store/useAuthStore';
import { BrandMark } from '../ui/BrandMark';
import { Button } from '../ui/Button';
import { LARGO_MIN, mensajeCodigo, mensajeEspera } from '../../lib/codigoAcceso';
import { CampoCodigo } from './CampoCodigo';

/** Tapa toda la app hasta que se escribe el código (o administración lo pone, la primera vez). */
export const PantallaCodigo = () => {
  const codigo = useAuthStore((s) => s.codigo);
  const enviar = useAuthStore((s) => s.enviarCodigo);
  const revisar = useAuthStore((s) => s.revisarCodigo);
  const logout = useAuthStore((s) => s.logout);
  const [valor, setValor] = useState('');
  const [repetido, setRepetido] = useState('');
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  if (!codigo) return null;
  const crear = codigo.modo === 'crear';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (enviando || valor.length < LARGO_MIN) return;
    if (crear && valor !== repetido) { setError('Los dos códigos no coinciden.'); return; }
    setEnviando(true); setError('');
    const r = await enviar(valor);
    setEnviando(false);
    if (!r.ok) { setError(mensajeCodigo(r)); setValor(''); setRepetido(''); }
  };
  const aviso = error || (codigo.modo === 'pedir' && codigo.espera > 0 ? mensajeEspera(codigo.espera) : '');

  return (
    <div role="dialog" aria-modal="true" aria-label="Código de acceso" className="acceso fixed inset-0 z-[9999] flex items-center justify-center p-4 overflow-y-auto">
      <span className="mesh" aria-hidden><i /><i /><i /></span>
      <div className="acceso-caja relative w-full max-w-sm space-y-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="w-14 h-14 rounded-2xl bg-white border border-gray-200 flex items-center justify-center shadow-raised text-accent-500"><BrandMark size={26} /></div>
          <h1 className="text-2xl font-bold text-gray-900 tracking-tight">{crear ? 'Pon el código de la app' : 'Código de acceso'}</h1>
          <p className="text-sm text-gray-500">{crear ? 'Será el mismo para todo el equipo. Desde ahora se pedirá al entrar, además de la contraseña.' : 'Escríbelo para entrar.'}</p>
        </div>
        <div className="bg-white border border-gray-200 rounded-card shadow-card p-8">
          {codigo.modo === 'error' ? (
            <div className="space-y-4 text-center">
              <p className="text-sm text-gray-600">No se ha podido comprobar tu acceso. Mira tu conexión.</p>
              <Button variant="primary" className="w-full" onClick={() => void revisar()}>Reintentar</Button>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-4">
              <CampoCodigo label={crear ? 'Código nuevo' : 'Código'} value={valor} onChange={setValor} autoFocus />
              {crear && <CampoCodigo label="Repítelo" value={repetido} onChange={setRepetido} />}
              {aviso && <p role="alert" className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{aviso}</p>}
              <Button type="submit" variant="primary" className="w-full" loading={enviando} disabled={valor.length < LARGO_MIN}>{crear ? 'Guardar y entrar' : 'Entrar'}</Button>
              {!crear && <p className="text-xs text-gray-500 text-center">¿Lo has olvidado? Pídeselo a administración.</p>}
            </form>
          )}
        </div>
        <button type="button" className="block mx-auto text-sm text-gray-500 underline" onClick={() => void logout()}>Cerrar sesión</button>
      </div>
    </div>
  );
};
