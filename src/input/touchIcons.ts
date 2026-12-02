/** Line icons drawn on a 24-unit grid; stroke and fill follow the button's text colour. */
const svgIcon = (body: string): string =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
export const ICON_JUMP = svgIcon('<path d="M12 19V6M6 11.5 12 5.5l6 6"/>');
export const ICON_CROUCH = svgIcon('<path d="M12 4v10M7 9.5l5 5 5-5M5.5 19.5h13"/>');
export const ICON_SPRINT = svgIcon(
  '<path d="M13.5 2.5 5 13.5h6.5l-1 8 8.5-11h-6.5z" fill="currentColor" stroke-width="1.6"/>',
);
export const ICON_INTERACT = svgIcon(
  '<path d="M8 13V7a1.5 1.5 0 0 1 3 0v4.5M11 11V5.5a1.5 1.5 0 0 1 3 0V11M14 11V7a1.5 1.5 0 0 1 3 0v7a6.5 6.5 0 0 1-6.5 6.5h-.5a5.5 5.5 0 0 1-4.4-2.2L4 14.8a1.6 1.6 0 0 1 2.5-2L8 14.5"/>',
);
export const ICON_PAUSE = svgIcon('<path d="M9 6v12M15 6v12" stroke-width="3.4"/>');
