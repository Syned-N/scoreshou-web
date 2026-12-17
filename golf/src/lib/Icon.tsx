const shapes = {
  bell: <path d="M6 10a6 6 0 0 1 12 0c0 5 2 5 2 7H4c0-2 2-2 2-7ZM12 2v2m-2 16a2.5 2.5 0 0 0 4 0" />,
  message: <path d="M21 11a9 8 0 0 1-9 8 10 10 0 0 1-4-.8L3 21l1.5-5.6A9 8 0 1 1 21 11ZM8 10h8m-8 4h5" />,
  home: <path d="M3 11 12 3l9 8M5 10v11h5v-7h4v7h5V10" />,
  person: <><circle cx="12" cy="7" r="4" /><path d="M4 21a8 8 0 0 1 16 0Z" /></>,
  players: <><circle cx="12" cy="7" r="3.5" /><path d="M5.5 20a6.5 6.5 0 0 1 13 0ZM6 6a3 3 0 0 0 0 6m12-6a3 3 0 0 1 0 6M5 14q-4 0-4 5h2m16-5q4 0 4 5h-2" /></>,
  games: <path d="M6 3h12v5a6 6 0 0 1-12 0ZM6 5H2q0 7 5 7m11-7h4q0 7-5 7m-5 2v6m-5 1h10" />,
  score: <path d="M5 22V4c5-5 9 5 16 0v10c-7 5-11-5-16 0" />,
  settle: <><ellipse cx="12" cy="5" rx="8" ry="3" /><path d="M4 5v13c0 4 16 4 16 0V5M4 9c0 4 16 4 16 0M4 14c0 4 16 4 16 0" /></>,
  plus: <path d="M12 3v18M3 12h18" />,
  next: <path d="m9 5 7 7-7 7" />,
  down: <path d="m5 9 7 7 7-7" />,
};

export default function Icon({ name, size = 22 }: { name: keyof typeof shapes; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {shapes[name]}
    </svg>
  );
}
