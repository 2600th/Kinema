import { UI_ICONS, type UiIconName } from "../icons";

/** Pill menu button, optionally with a coloured icon tile before the label. */
export function createMenuButton(label: string, onClick: () => void, icon?: UiIconName): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "menu-button";
  if (icon) {
    const tile = document.createElement("span");
    tile.className = "menu-button-icon";
    tile.innerHTML = UI_ICONS[icon];
    const text = document.createElement("span");
    text.className = "menu-button-label";
    text.textContent = label;
    button.classList.add("menu-button-with-icon");
    button.append(tile, text);
  } else {
    button.textContent = label;
  }
  button.addEventListener("click", onClick);
  return button;
}
