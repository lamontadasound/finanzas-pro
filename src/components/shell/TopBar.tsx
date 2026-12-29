import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Bell, HardDriveDownload, LogOut, Bot, KeyRound, Lock } from 'lucide-react';
import { diasPendienteDe, lineaDeIngreso } from '../../lib/contabilidad';
import { useAuthStore } from '../../store/useAuthStore';
import { useStore } from '../../store/useStore';
import { isItemActive, type Space } from './spaces';
import { SpaceGlyph } from './Dock';
import { useAvisosMontada } from '../../hooks/useAvisosMontada';
import { useRecordatoriosCierre } from '../../hooks/useRecordatoriosCierre';
import { CambiarCodigo } from '../acceso/CambiarCodigo';
import { ListaAvisos } from '../avisos/ListaAvisos';

const downloadBackup = () => {
  const s = useStore.getState();
  const blob = new Blob(
    [JSON.stringify({
      version: '4',
      exportedAt: new Date().toISOString(),
      data: { eventos: s.eventos, ingresos: s.ingresos, gastos: s.gastos, suplidos: s.suplidos, facturas: s.facturas, equipo: s.equipo },
    }, null, 2)],
    { type: 'application/json' },
  );
  const a = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(blob),
    download: `finanzas-backup-${new Date().toISOString().slice(0, 10)}.json`,
  });
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
};

const ProfileMenu = () => {
  const { user, logout, isAdmin, canViewLinea, bloquear } = useAuthStore();
  const [cambiando, setCambiando] = useState(false);
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); };
  }, [open]);

  const initial = (user?.nombre || 'M').slice(0, 1).toUpperCase();

  return (
    <div className="relative" ref={ref}>
      <button className="flex items-center gap-2 press" onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open} aria-label="Mi cuenta">
        <span className="avatar">{initial}</span>
        <span className="hidden xl:block text-left leading-tight">
          <b className="block text-[13px] font-semibold">{user?.nombre}</b>
          <small className="block text-[11px] text-ink-3 max-w-[130px] truncate">{user?.email}</small>
        </span>
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            className="popover right-0 top-[calc(100%+10px)] w-64"
            style={{ transformOrigin: 'top right' }}
            initial={{ opacity: 0, scale: 0.94, filter: 'blur(6px)' }}
            animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
            exit={{ opacity: 0, scale: 0.96, filter: 'blur(4px)' }}
            transition={{ type: 'spring', bounce: 0, duration: 0.3 }}
          >
            <div className="px-3 py-2.5">
              <p className="text-[15px] font-semibold">{user?.nombre}</p>
              <p className="text-[12px] text-ink-3 truncate">{user?.email}</p>
            </div>
            <div className="popover-sep" />
            {isAdmin() && (
              <button role="menuitem" className="popover-item" onClick={() => { downloadBackup(); setOpen(false); }}>
                <HardDriveDownload size={16} /> Copia de seguridad
              </button>
            )}
            {canViewLinea('montada_sound') && (
              <button role="menuitem" className="popover-item" onClick={() => { navigate('/lineas/montada-sound/conectar-claude'); setOpen(false); }}>
                <Bot size={16} /> Conectar con Claude
              </button>
            )}
            {isAdmin() && (
            <button role="menuitem" className="popover-item" onClick={() => { setCambiando(true); setOpen(false); }}>
              <KeyRound size={16} /> Cambiar el código
            </button>
            )}
            <button role="menuitem" className="popover-item" onClick={() => { setOpen(false); void bloquear(); }}>
              <Lock size={16} /> Bloquear ahora
            </button>
            <button role="menuitem" className="popover-item text-[#d70015]" onClick={async () => { await logout(); navigate('/login'); }}>
              <LogOut size={16} /> Cerrar sesión
            </button>
          </motion.div>
        )}
      </AnimatePresence>
      {cambiando && <CambiarCodigo onClose={() => setCambiando(false)} />}
    </div>
  );
};

/** Campana: avisos de La Montada y cobros con 30 días o más del resto de líneas. */
const AvisosCobro = ({ space }: { space: Space }) => {
  const lineas = useAuthStore((s) => s.lineasVisibles());
  const ingresos = useStore((s) => s.ingresos);
  // En la campana, los eventos sin cerrar son personales (los recordatorios de cada socio).
  const avisos = useAvisosMontada().filter((a) => a.tipo !== 'evento_abierto');
  const recordatorios = useRecordatoriosCierre();
  const [abierto, setAbierto] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setAbierto(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAbierto(false); };
    document.addEventListener('mousedown', fuera); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', fuera); document.removeEventListener('keydown', esc); };
  }, [abierto]);
  // Las otras líneas siguen avisando de cobros con 30 días o más.
  // Dentro de una línea, solo sus avisos; en Mi espacio y Contabilidad, los de todas.
  const linea = space.linea;
  const verMontada = !linea || linea === 'montada_sound';
  const otros = ingresos.filter((i) => lineaDeIngreso(i) !== 'montada_sound' && lineas.includes(lineaDeIngreso(i)) && (!linea || lineaDeIngreso(i) === linea) && ['pendiente', 'parcial'].includes(i.estadoPago) && diasPendienteDe(i) >= 30).length;
  // Los leads a los que volver a escribir cuentan como un solo aviso.
  const deLeads = avisos.filter((a) => a.tipo === 'lead_volver').length;
  const n = (verMontada ? avisos.length - Math.max(0, deLeads - 1) + recordatorios.length : 0) + otros;
  return (
    <div className="relative" ref={ref}>
      <button type="button" className="round-btn" aria-label={`${n} avisos`} aria-expanded={abierto} onClick={() => setAbierto(!abierto)}>
        <Bell size={16} />
        {n > 0 && <span className="round-badge num">{n}</span>}
      </button>
      <AnimatePresence>
        {abierto && (
          <motion.div role="dialog" aria-label="Avisos" initial={{ opacity: 0, y: -6, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6, scale: 0.98 }} transition={{ duration: 0.16 }}
            className="popover absolute right-0 mt-2 w-[min(380px,calc(100vw-32px))] max-h-[70vh] overflow-y-auto p-4 z-50" style={{ transformOrigin: 'top right' }}>
            <p className="font-semibold text-[15px] mb-3">Avisos</p>
            {verMontada && recordatorios.length > 0 && <section className="mb-4">
              <h3 className="text-[13px] font-semibold flex justify-between"><span>Tus eventos sin cerrar</span><span className="num text-ink-3">{recordatorios.length}</span></h3>
              <ul className="mt-1 space-y-1">{recordatorios.slice(0, 5).map((r) => (
                <li key={r.ingreso.id}><Link to={`/lineas/montada-sound/eventos?abrir=${encodeURIComponent(r.ingreso.id)}`} onClick={() => setAbierto(false)} className="block rounded-lg px-2 py-1.5 hover:bg-black/[.04]">
                  <span className="block text-[13.5px] truncate">{r.ingreso.concepto}</span>
                  <span className="block text-[12.5px] text-ink-3">Hace {r.dias} días{r.numero <= 10 ? ` · recordatorio ${r.numero}` : ''}{r.motivo === 'sin_responsable' ? ' · sin responsable' : r.motivo === 'julia' ? ' · más de 15 días' : ''}{r.faltas.length ? ` · falta: ${r.faltas.join(', ')}` : ' · listo para cerrar'}</span>
                </Link></li>
              ))}</ul>
              {recordatorios.length > 5 && <Link to="/lineas/montada-sound/eventos" onClick={() => setAbierto(false)} className="text-[12.5px] underline text-ink-3">Ver los {recordatorios.length} en Eventos</Link>}
            </section>}
            {verMontada && useAuthStore.getState().canViewLinea('montada_sound') && <ListaAvisos avisos={avisos} max={3} onIr={() => setAbierto(false)} />}
            {otros > 0 && <Link to="/contabilidad/pagos" onClick={() => setAbierto(false)} className="block mt-4 text-[13.5px] underline">{otros} cobros con más de 30 días{linea ? '' : ' en otras líneas'}</Link>}
            {!verMontada && otros === 0 && <p className="text-[13.5px] text-ink-3">Todo en orden: no hay avisos.</p>}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export const TopBar = ({ space }: { space: Space }) => {
  const { pathname } = useLocation();
  const scroller = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Mantiene visible la pestaña activa cuando la barra se desplaza en móvil.
  useEffect(() => {
    const el = scroller.current?.querySelector<HTMLElement>('[aria-current="page"]');
    el?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }, [pathname]);

  return (
    <header className="topbar" data-scrolled={scrolled}>
      <div className="topbar-inner">
        <Link to={space.home} className="topbar-brand flex items-center gap-2.5 shrink-0 press">
          <SpaceGlyph space={space} size={30} />
          <span className="text-[17px] font-semibold tracking-[-0.02em]">{space.label}</span>
        </Link>

        {space.items.length > 1 && (
          <div ref={scroller} className="segbar" role="navigation" aria-label={`Apartados de ${space.label}`}>
            {space.items.map((item) => {
              const active = isItemActive(item, pathname);
              return (
                <Link key={item.to} to={item.to} className="seg" aria-current={active ? 'page' : undefined}>
                  {active && (
                    <motion.span layoutId={`seg-${space.id}`} className="seg-pill" transition={{ type: 'spring', bounce: 0.15, duration: 0.45 }} />
                  )}
                  <span className="relative">{item.label}</span>
                </Link>
              );
            })}
          </div>
        )}

        <div className="flex items-center gap-2.5 shrink-0 ml-auto">
          <AvisosCobro space={space} />
          <ProfileMenu />
        </div>
      </div>
    </header>
  );
};
