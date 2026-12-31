import { useTheme, type ThemePref } from '../providers/ThemeProvider.tsx';

interface Option {
  pref: ThemePref;
  title: string;
  label: string;
}

const OPTIONS: readonly Option[] = [
  { pref: 'light', title: 'Light mode', label: 'Light mode' },
  { pref: 'dark', title: 'Dark mode', label: 'Dark mode' },
  { pref: 'system', title: 'System colour mode', label: 'System colour mode' },
];

function ThemeIcon({ pref }: { pref: ThemePref }) {
  if (pref === 'light') {
    return (
      <svg
        viewBox="0 0 24 24"
        width="16"
        height="16"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
      </svg>
    );
  }
  if (pref === 'dark') {
    return (
      <svg
        viewBox="0 0 24 24"
        width="16"
        height="16"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
      </svg>
    );
  }
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="2" y="3" width="20" height="14" rx="2" />
      <path d="M8 21h8M12 17v4" />
    </svg>
  );
}

export function ThemeSwitch() {
  const { pref, setPref } = useTheme();
  return (
    <span className="theme-switch" role="group" aria-label="Colour mode">
      {OPTIONS.map((option) => {
        const active = pref === option.pref;
        return (
          <button
            key={option.pref}
            type="button"
            data-theme-set={option.pref}
            title={option.title}
            aria-label={option.label}
            aria-pressed={active}
            className={active ? 'active' : undefined}
            onClick={() => setPref(option.pref)}
          >
            <ThemeIcon pref={option.pref} />
          </button>
        );
      })}
    </span>
  );
}
