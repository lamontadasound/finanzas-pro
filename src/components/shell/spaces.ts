import {
  TrendingUp, CalendarDays,
  AudioLines, Disc3, Crown, House, Calculator, Settings2,
  LayoutGrid, ArrowDownLeft, Receipt, Contact, FileText, Signature,
  ReceiptText, Boxes, Split, CreditCard, ChartNoAxesColumn, Landmark, Users, Wallet, Gauge, PiggyBank, FolderOpen, IdCard,
} from 'lucide-react';
import type { LineaId } from '../../config/businessLines';
import type { ModuloId } from '../../types';

export type SpaceIcon = typeof House;

export interface SpaceItem {
  to: string;
  label: string;
  icon: SpaceIcon;
  /** Rutas adicionales que también marcan este apartado como activo. */
  alsoActive?: string[];
  end?: boolean;
  /** Solo lo ve la administración. */
  soloAdmin?: boolean;
}

export interface Space {
  id: string;
  label: string;
  icon: SpaceIcon;
  /** Color del icono del dock y del ambiente de fondo. */
  tint: { from: string; to: string; glow: string; /** Texto sobre el color (oscuro en tintes claros) */ ink?: string };
  home: string;
  prefixes: string[];
  items: SpaceItem[];
  linea?: LineaId;
  modulo?: ModuloId;
  adminOnly?: boolean;
}

const montada = '/lineas/montada-sound';
const dj = '/lineas/dj';
const rm = '/lineas/real-madrid';

export const SPACES: Space[] = [
  {
    id: 'home', label: 'Mi espacio', icon: House,
    tint: { from: '#1c1c1e', to: '#55555c', glow: '#a1a1aa' },
    home: '/', prefixes: ['/contabilidad/informes', '/contabilidad/pagos'],
    items: [
      { to: '/', label: 'Resumen', icon: LayoutGrid, end: true },
      { to: '/contabilidad/informes', label: 'Informes', icon: ChartNoAxesColumn },
      { to: '/contabilidad/pagos', label: 'Pagos', icon: CreditCard, alsoActive: ['/contabilidad/pagos-pendientes'] },
    ],
  },
  {
    id: 'personal', label: 'Mis finanzas', icon: PiggyBank,
    tint: { from: '#5b2fb0', to: '#9a6bf0', glow: '#c4a8ff' },
    home: '/personal', prefixes: ['/personal'], adminOnly: true,
    items: [{ to: '/personal', label: 'Mis finanzas', icon: PiggyBank }],
  },
  {
    id: 'montada', label: 'La Montada', icon: AudioLines, linea: 'montada_sound',
    tint: { from: '#d99a00', to: '#ffcc33', glow: '#ffd75e', ink: '#1d1d1f' },
    home: `${montada}/panel`, prefixes: [montada, '/montada/'],
    items: [
      { to: `${montada}/panel`, label: 'Panel', icon: Gauge },
      { to: `${montada}/eventos`, label: 'Eventos', icon: CalendarDays, alsoActive: [`${montada}/calendario`] },
      { to: `${montada}/ingresos`, label: 'Ingresos', icon: ArrowDownLeft },
      { to: `${montada}/gastos-eventos`, label: 'Gastos', icon: Receipt, alsoActive: [`${montada}/gastos`] },
      { to: `${montada}/clientes`, label: 'Base de datos', icon: Contact },
      { to: `${montada}/crm`, label: 'CRM', icon: Users },
      { to: `${montada}/presupuestos`, label: 'Presupuestos', icon: FileText },
      { to: `${montada}/contratos`, label: 'Contratos', icon: Signature },
      { to: `${montada}/generar-facturas`, label: 'Facturas', icon: ReceiptText },
      { to: `${montada}/inversiones`, label: 'Inversiones', icon: Boxes },
      { to: `${montada}/reparto-socios`, label: 'Reparto', icon: Split },
      { to: `${montada}/pagos`, label: 'Pagos', icon: CreditCard },
      { to: `${montada}/caja`, label: 'Caja', icon: Wallet, alsoActive: [`${montada}/movimientos`] },
      { to: `${montada}/resultados`, label: 'Resultados', icon: ChartNoAxesColumn, alsoActive: [`${montada}/informes`] },
      { to: `${montada}/trabajadores`, label: 'Trabajadores', icon: IdCard, soloAdmin: true },
      { to: `${montada}/documentos`, label: 'Documentos', icon: FolderOpen },
    ],
  },
  {
    id: 'dj', label: 'DJ', icon: Disc3, linea: 'dj',
    tint: { from: '#4a0b24', to: '#a3194a', glow: '#d9437a' },
    home: `${dj}/resumen`, prefixes: [dj, '/dj/'],
    items: [
      { to: `${dj}/resumen`, label: 'Resumen', icon: LayoutGrid },
      { to: '/dj/ingresos', label: 'Ingresos', icon: ArrowDownLeft },
      { to: '/dj/gastos-actuacion', label: 'Gastos', icon: Receipt, alsoActive: ['/dj/gastos'] },
      { to: `${dj}/generar-facturas`, label: 'Facturas', icon: ReceiptText },
      { to: `${dj}/pagos`, label: 'Pagos', icon: CreditCard },
      { to: '/dj/informes', label: 'Informes', icon: ChartNoAxesColumn },
    ],
  },
  {
    id: 'rm', label: 'Real Madrid', icon: Crown, linea: 'real_madrid',
    tint: { from: '#0a47b8', to: '#3d8bff', glow: '#7fb2ff' },
    home: `${rm}/resumen`, prefixes: [rm],
    items: [
      { to: `${rm}/resumen`, label: 'Resumen', icon: LayoutGrid },
      { to: `${rm}/ingresos`, label: 'Ingresos', icon: ArrowDownLeft },
      { to: `${rm}/gastos-actuacion`, label: 'Gastos', icon: Receipt, alsoActive: [`${rm}/gastos`] },
      { to: `${rm}/inversiones`, label: 'Inversiones', icon: Boxes },
      { to: `${rm}/generar-facturas`, label: 'Facturas', icon: ReceiptText },
      { to: `${rm}/pagos`, label: 'Pagos', icon: CreditCard },
      { to: `${rm}/informes`, label: 'Informes', icon: ChartNoAxesColumn },
    ],
  },
  {
    id: 'conta', label: 'Contabilidad', icon: Calculator, modulo: 'contabilidad',
    tint: { from: '#1b7f3b', to: '#34c759', glow: '#7ee2a0' },
    home: '/contabilidad/facturas', prefixes: ['/contabilidad'],
    items: [
      { to: '/contabilidad/facturas', label: 'Facturas', icon: ReceiptText },
      { to: '/contabilidad/impuestos', label: 'Impuestos', icon: Landmark },
      { to: '/contabilidad/resultados', label: 'Resultados', icon: ChartNoAxesColumn },
      { to: '/contabilidad/prevision', label: 'Previsión', icon: TrendingUp },
    ],
  },
  {
    id: 'admin', label: 'Ajustes', icon: Settings2, modulo: 'administracion',
    tint: { from: '#6c6c70', to: '#aeaeb2', glow: '#c7c7cc' },
    home: '/admin/usuarios', prefixes: ['/admin'],
    items: [
      { to: '/admin/usuarios', label: 'Usuarios y permisos', icon: Users },
    ],
  },
];

const startsWith = (path: string, prefix: string) =>
  prefix.endsWith('/') ? path.startsWith(prefix) : path === prefix || path.startsWith(prefix + '/');

/** Espacio activo: el que tenga el prefijo más largo que encaje con la ruta. */
export function spaceForPath(pathname: string): Space {
  let best: Space = SPACES[0];
  let bestLen = -1;
  for (const s of SPACES) {
    for (const p of s.prefixes) {
      if (startsWith(pathname, p) && p.length > bestLen) { best = s; bestLen = p.length; }
    }
  }
  return best;
}

export function isItemActive(item: SpaceItem, pathname: string) {
  if (item.end) return pathname === item.to;
  return [item.to, ...(item.alsoActive ?? [])].some((p) => startsWith(pathname, p));
}
