import { useI18n } from '@/i18n';

export type ChartKind = 'line' | 'bar' | 'pie';
type Quote = { date: string; price: number };

const WIDTH = 720;
const HEIGHT = 300;
const LEFT = 76;
const RIGHT = 694;
const TOP = 18;
const BOTTOM = 258;
const DAY_MS = 86_400_000;
const COLORS = ['#b8d49a', '#76a965', '#397951', '#20665e', '#22465b'];
const day = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY_MS;

function priceBands(quotes: Quote[], number: Intl.NumberFormat) {
  const prices = quotes.map(({ price }) => price);
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  const width = Math.max(500, Math.ceil((high - low) / 2000) * 500);
  const start = Math.floor(low / width) * width;
  const counts = new Map<number, number>();
  for (const price of prices) {
    const band = Math.floor((price - start) / width);
    counts.set(band, (counts.get(band) ?? 0) + 1);
  }
  let offset = 0;
  return [...counts.entries()].sort(([a], [b]) => a - b).map(([band, count], index) => {
    const lower = start + band * width;
    const position = offset;
    offset += count;
    return {
      color: COLORS[index],
      label: `₹${number.format(lower)} – <₹${number.format(lower + width)}`,
      count,
      from: position / quotes.length * 100,
      to: offset / quotes.length * 100,
    };
  });
}

export default function CottonPriceChart({ quotes, kind }: { quotes: Quote[]; kind: ChartKind }) {
  const { lang, t } = useI18n();
  const locale = lang === 'mr' ? 'mr-IN' : 'en-IN';
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const shortDate = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const dateLabel = (value: number) => shortDate.format(new Date(value * DAY_MS));
  if (!quotes.length) return null;

  if (kind === 'pie') {
    const bands = priceBands(quotes, number);
    const percent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 });
    const fill = bands.map(({ color, from, to }) => `${color} ${from}% ${to}%`).join(', ');
    return <div className="cotton-chart-pie">
      <div className="cotton-chart-disc" aria-hidden="true" style={{ background: `conic-gradient(${fill})` }} />
      <ul className="cotton-chart-legend" aria-label={t('charts.priceBands')}>
        {bands.map(({ color, label, count }) => <li key={label}>
          <span className="cotton-chart-swatch" style={{ backgroundColor: color }} aria-hidden="true" />
          <strong>{label}</strong>
          <span>{number.format(count)} · {percent.format(count / quotes.length)}</span>
        </li>)}
      </ul>
    </div>;
  }

  const first = day(quotes[0].date);
  const last = day(quotes[quotes.length - 1].date);
  const barInset = kind === 'bar' ? 12 : 0;
  const prices = quotes.map(({ price }) => price);
  const lower = kind === 'bar' ? 0 : Math.max(0, Math.floor((Math.min(...prices) - 1) / 250) * 250);
  const step = Math.max(250, Math.ceil((Math.max(...prices) - lower) / 1000) * 250);
  const upper = lower + step * 4;
  const x = (value: number) => first === last ? (LEFT + RIGHT) / 2
    : LEFT + barInset + (value - first) / (last - first) * (RIGHT - LEFT - 2 * barInset);
  const y = (value: number) => BOTTOM - (value - lower) / (upper - lower) * (BOTTOM - TOP);
  const ticks = [...new Set(Array.from({ length: 5 }, (_, index) => Math.round(first + (last - first) * index / 4)))];
  const points = quotes.map((quote) => ({ ...quote, day: day(quote.date), x: x(day(quote.date)), y: y(quote.price) }));
  const line = points.map((point, index) =>
    `${points[index - 1]?.day === point.day - 1 ? 'L' : 'M'}${point.x},${point.y}`).join(' ');
  const bar = Math.min(18, (RIGHT - LEFT - 2 * barInset) / Math.max(1, last - first) * 0.72);

  return <div className="cotton-chart-scroll">
    <svg className="cotton-chart-svg" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img"
      aria-label={t(kind === 'line' ? 'charts.line' : 'charts.bar')}>
      {[0, 1, 2, 3, 4].map((tick) => {
        const value = lower + tick * step;
        return <g key={tick}>
          <line x1={LEFT} x2={RIGHT} y1={y(value)} y2={y(value)} className="cotton-chart-gridline" />
          <text x={LEFT - 10} y={y(value) + 4} textAnchor="end">₹{number.format(value)}</text>
        </g>;
      })}
      {ticks.map((tick) => <text key={tick} x={x(tick)} y={BOTTOM + 24}
        textAnchor={ticks.length === 1 ? 'middle' : tick === first ? 'start' : tick === last ? 'end' : 'middle'}>{dateLabel(tick)}</text>)}
      {kind === 'line' && <path className="cotton-chart-line" d={line} />}
      {points.map((point) => {
        const title = `${dateLabel(point.day)} · ₹${number.format(point.price)}`;
        return kind === 'line'
          ? <circle key={point.date} cx={point.x} cy={point.y} r={4} className="cotton-chart-point"><title>{title}</title></circle>
          : <rect key={point.date} x={point.x - bar / 2} y={point.y} width={bar} height={BOTTOM - point.y}
            rx={2} className="cotton-chart-bar"><title>{title}</title></rect>;
      })}
    </svg>
  </div>;
}
