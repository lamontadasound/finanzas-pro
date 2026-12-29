import { useState } from 'react';
import type { FormEvent } from 'react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { cambiarCodigo, LARGO_MIN, mensajeCodigo } from '../../lib/codigoAcceso';
import { CampoCodigo } from './CampoCodigo';

export const CambiarCodigo = ({ onClose }: { onClose: () => void }) => {
  const [actual, setActual] = useState('');
  const [nuevo, setNuevo] = useState('');
  const [repetido, setRepetido] = useState('');
  const [error, setError] = useState('');
  const [hecho, setHecho] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (enviando) return;
    if (nuevo !== repetido) { setError('Los dos códigos nuevos no coinciden.'); return; }
    setEnviando(true); setError('');
    const r = await cambiarCodigo(actual, nuevo);
    setEnviando(false);
    if (r.ok) setHecho(true); else setError(mensajeCodigo(r));
  };
  return (
    <Modal open onClose={onClose} title="Cambiar el código de la app" size="sm">
      {hecho ? (
        <div className="space-y-4"><p role="status" className="text-sm">Código cambiado. A todo el equipo se le pedirá el nuevo: acuérdate de dárselo.</p><Button variant="primary" className="w-full" onClick={onClose}>Listo</Button></div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <CampoCodigo label="Código actual" value={actual} onChange={setActual} autoFocus />
          <CampoCodigo label="Código nuevo" value={nuevo} onChange={setNuevo} />
          <CampoCodigo label="Repite el nuevo" value={repetido} onChange={setRepetido} />
          {error && <p role="alert" className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}
          <Button type="submit" variant="primary" className="w-full" loading={enviando} disabled={actual.length < LARGO_MIN || nuevo.length < LARGO_MIN}>Cambiar código</Button>
        </form>
      )}
    </Modal>
  );
};
