const I = ({ d, children }: { d?: string; children?: React.ReactNode }) => (
  <svg className="i" viewBox="0 0 24 24" aria-hidden="true">{d ? <path d={d} /> : children}</svg>
);
export const Icon = {
  pause: () => <I d="M8 5v14M16 5v14" />,
  play: () => <I d="M7 5l12 7-12 7z" />,
  fast: () => <I d="M3 6l9 6-9 6zM12 6l9 6-9 6z" />,
  sun: () => <I><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8" /></I>,
  rain: () => <I><path d="M7 15.5a4.5 4.5 0 1 1 1.2-8.8A5.5 5.5 0 0 1 18.5 9a3.3 3.3 0 0 1-.5 6.5z" /><path d="M8 19l-1 2M12.5 19l-1 2M17 19l-1 2" /></I>,
  zoomOut: () => <I><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5L21 21M7.5 10.5h6" /></I>,
  zoomIn: () => <I><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5L21 21M7.5 10.5h6M10.5 7.5v6" /></I>,
  follow: () => <I><circle cx="12" cy="12" r="7" /><circle cx="12" cy="12" r="2.2" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /></I>,
  close: () => <I d="M6 6l12 12M18 6L6 18" />,
};
