const paths = {
  leaf: 'M20 4c-9 0-15 4-15 10a5 5 0 0 0 5 5c6 0 10-6 10-15ZM4 20l9-9',
  home: 'm3 10 9-7 9 7v10H3z M9 20v-6h6v6',
  chart: 'M4 4v16h16 M7 15l4-4 4 2 5-7',
  market: 'M4 10v10h16V10 M3 10l2-6h14l2 6H3 M9 20v-6h6v6',
  chat: 'M20 11a7 7 0 0 1-7 7H9l-5 3v-5a7 7 0 0 1 5-12h4a7 7 0 0 1 7 7ZM8 11h8',
  weather: 'M6 16h12a3 3 0 1 0-.8-5.9 5 5 0 0 0-9.5 1.1A2.5 2.5 0 1 0 6 16ZM5 4v2 M2 7h2 M9 3l-1 2 M8 20l-1 2 M13 20l-1 2 M18 20l-1 2',
  scheme: 'M5 9v11h14V9 M3 9l9-5 9 5H3 M9 20v-6h6v6',
  field: 'm3 11 9-6 9 6-9 8z M7 14l9-6 M11 17l9-6',
  user: 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2',
  arrow: 'M4 12h15m-6-6 6 6-6 6',
  pin: 'M19 10c0 5-7 10-7 10s-7-5-7-10a7 7 0 1 1 14 0ZM14 10a2 2 0 1 0-4 0 2 2 0 0 0 4 0Z',
  info: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM12 11v6 M12 7h.01',
};

export default function WorkspaceIcon({ name }: { name: keyof typeof paths }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"
      strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}
