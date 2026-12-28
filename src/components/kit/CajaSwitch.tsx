import { useLocation, useNavigate } from 'react-router-dom';
import { Segmented } from './index';

const BASE = '/lineas/montada-sound';

/** La Montada · Caja: saldos de las cuentas y libro de movimientos. */
export const CajaSwitch = () => {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  return (
    <Segmented
      id="caja-switch"
      value={pathname.startsWith(`${BASE}/movimientos`) ? 'movimientos' : 'caja'}
      onChange={(v) => navigate(`${BASE}/${v}`)}
      options={[{ value: 'caja', label: 'Saldos' }, { value: 'movimientos', label: 'Movimientos' }]}
    />
  );
};
