import { useMemo } from 'react';

// Cifra dibujada con puntos (matriz 5×7). El texto real va siempre en el DOM:
// los puntos son solo dibujo.
const GLIFOS: Record<string, string[]> = {
  '0': ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  '1': ['010', '110', '010', '010', '010', '010', '111'],
  '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  '3': ['11111', '00010', '00100', '00010', '00001', '10001', '01110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  '€': ['00111', '01000', '11110', '01000', '11110', '01000', '00111'],
  '-': ['000', '000', '000', '111', '000', '000', '000'],
  '.': ['0', '0', '0', '0', '0', '0', '1'],
  ',': ['00', '00', '00', '00', '00', '01', '10'],
  ' ': ['0', '0', '0', '0', '0', '0', '0'],
};

const formato = (v: number, cents: boolean) => (Number.isFinite(v) ? v : 0).toLocaleString('es-ES', {
  style: 'currency', currency: 'EUR', useGrouping: 'always',
  minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0,
} as Intl.NumberFormatOptions);

export const DotMoney = ({ value, cents = false }: { value: number; cents?: boolean }) => {
  const texto = formato(value, cents);
  const { puntos, ancho } = useMemo(() => {
    const puntos: { x: number; y: number }[] = [];
    let x = 0;
    for (const c of texto.replace(/\s/g, ' ').replace('−', '-')) {
      const g = GLIFOS[c];
      if (!g) continue;
      g.forEach((fila, y) => [...fila].forEach((on, i) => { if (on === '1') puntos.push({ x: x + i, y }); }));
      x += g[0].length + 1;
    }
    return { puntos, ancho: Math.max(1, x - 1) };
  }, [texto]);
  return (
    <span className="dotnum">
      <span className="sr-only">{texto}</span>
      <svg key={texto} viewBox={`0 0 ${ancho} 7`} aria-hidden style={{ aspectRatio: `${ancho} / 7` }}>
        {puntos.map((p) => (
          <circle key={`${p.x}-${p.y}`} cx={p.x + 0.5} cy={p.y + 0.5} r={0.41} style={{ animationDelay: `${120 + p.x * 11 + p.y * 16}ms` }} />
        ))}
      </svg>
    </span>
  );
};
