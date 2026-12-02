/**
 * Small inline SVG glyphs for menu buttons (24×24, drawn in currentColor).
 * Kept as strings so menus stay plain DOM without an icon dependency.
 */
const svg = (body: string): string =>
  `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">${body}</svg>`;

export const UI_ICONS = {
  play: svg(
    '<path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.6-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" fill="currentColor"/>',
  ),
  levels: svg(
    '<rect x="3.5" y="3.5" width="7.5" height="7.5" rx="2.2" fill="currentColor"/><rect x="13" y="3.5" width="7.5" height="7.5" rx="2.2" fill="currentColor" opacity=".7"/><rect x="3.5" y="13" width="7.5" height="7.5" rx="2.2" fill="currentColor" opacity=".7"/><rect x="13" y="13" width="7.5" height="7.5" rx="2.2" fill="currentColor"/>',
  ),
  create: svg(
    '<path d="M12 2.8 20.5 7.4v9.2L12 21.2l-8.5-4.6V7.4L12 2.8Z" fill="currentColor" opacity=".55"/><path d="M12 2.8 20.5 7.4 12 12 3.5 7.4 12 2.8Z" fill="currentColor"/><path d="M12 12v9.2" stroke="#fff" stroke-width="1.6" stroke-linecap="round" opacity=".9"/>',
  ),
  settings: svg(
    '<path fill="currentColor" fill-rule="evenodd" d="M10.3 2.6a1 1 0 0 1 1-.8h1.4a1 1 0 0 1 1 .8l.36 1.9c.6.22 1.16.54 1.66.94l1.83-.64a1 1 0 0 1 1.2.45l.7 1.22a1 1 0 0 1-.21 1.25l-1.47 1.27a6.6 6.6 0 0 1 0 1.92l1.47 1.27a1 1 0 0 1 .21 1.25l-.7 1.22a1 1 0 0 1-1.2.45l-1.83-.64c-.5.4-1.06.72-1.66.94l-.36 1.9a1 1 0 0 1-1 .8h-1.4a1 1 0 0 1-1-.8l-.36-1.9a6.6 6.6 0 0 1-1.66-.94l-1.83.64a1 1 0 0 1-1.2-.45l-.7-1.22a1 1 0 0 1 .21-1.25l1.47-1.27a6.6 6.6 0 0 1 0-1.92L4.17 7.72a1 1 0 0 1-.21-1.25l.7-1.22a1 1 0 0 1 1.2-.45l1.83.64c.5-.4 1.06-.72 1.66-.94l.36-1.9ZM12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4Z"/>',
  ),
  help: svg(
    '<path d="M8.2 8.6a3.9 3.9 0 0 1 7.6 1.1c0 2.6-3.8 3.1-3.8 5.6" stroke="currentColor" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12" cy="19.6" r="1.9" fill="currentColor"/>',
  ),
  quit: svg(
    '<path d="M5 4.5A1.5 1.5 0 0 1 6.5 3h7A1.5 1.5 0 0 1 15 4.5V8h-2V5H7v14h6v-3h2v3.5a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 5 19.5v-15Z" fill="currentColor"/><path d="M11 12h9m0 0-3.2-3.2M20 12l-3.2 3.2" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  ),
  home: svg(
    '<path d="M3.6 11.2 12 3.8l8.4 7.4a1 1 0 0 1-.66 1.75H18.5v6.3a1 1 0 0 1-1 1h-3.3v-5h-4.4v5H6.5a1 1 0 0 1-1-1v-6.3H4.26a1 1 0 0 1-.66-1.75Z" fill="currentColor"/>',
  ),
} as const;

export type UiIconName = keyof typeof UI_ICONS;
