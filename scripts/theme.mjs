// Shared colour-mode (theme) assets for the offline site.
// Imported by build.mjs and build-resources.mjs so every page gets the same switch.

export const THEME_HEAD_SCRIPT =
  "<script>try{var t=localStorage.getItem('bot-theme');if(t==='light'||t==='dark')document.documentElement.setAttribute('data-theme',t);}catch(e){}</script>";

const icon = (body) =>
  `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;

// Sun / moon / monitor glyphs (inline SVG so the site stays fully offline).
const ICONS = {
  light: icon(
    '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>'
  ),
  dark: icon('<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>'),
  system: icon('<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>'),
};

const button = (mode, label) =>
  `<button type="button" data-theme-set="${mode}" title="${label}" aria-label="${label}" aria-pressed="${
    mode === 'system'
  }">${ICONS[mode]}</button>`;

export const THEME_SWITCH_HTML = `<span class="theme-switch" role="group" aria-label="Colour mode">
      ${button('light', 'Light mode')}
      ${button('dark', 'Dark mode')}
      ${button('system', 'System colour mode')}
    </span>`;
