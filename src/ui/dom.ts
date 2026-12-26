// Small helpers for the on-screen panels.
const CSS = `
.panel { position: fixed; left: 50%; top: 4vh; transform: translateX(-50%); width: min(860px, 94vw); max-height: 90vh;
  overflow: auto; z-index: 40; padding: 14px 18px; border-radius: 8px; background: rgba(20, 28, 36, 0.95);
  color: #e8edf2; font: 13px/1.45 system-ui, sans-serif; }
.panel h2 { font-size: 16px; margin: 0 0 6px; } .panel .note { color: #ffd166; min-height: 1.4em; }
.panel table { border-collapse: collapse; } .panel td, .panel th { padding: 2px 5px; vertical-align: middle; }
.panel button, .panel select { background: #2f4b66; color: #fff; border: 0; border-radius: 4px; padding: 3px 8px; font: inherit; cursor: pointer; }
.panel .bar { white-space: pre-wrap; font: 12px ui-monospace, Menlo, monospace; }
`;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, unknown> = {},
  ...children: Array<Node | string>
): HTMLElementTagNameMap[K] {
  const { style, ...rest } = props;
  const e = Object.assign(document.createElement(tag), rest);
  if (typeof style === 'string') e.style.cssText = style;
  e.append(...children);
  return e;
}

export function button(text: string, action: () => void, side?: 'right'): HTMLButtonElement {
  const b = el('button', { textContent: text, style: side ? 'float:right' : '' });
  b.addEventListener('click', () => {
    b.blur(); // so Space or Enter don't press it again while flying
    action();
  });
  return b;
}

let styled = false;
/** A hidden, centred panel. */
export function panel(parent: HTMLElement): HTMLDivElement {
  if (!styled) {
    styled = true;
    document.head.appendChild(el('style', { textContent: CSS }));
  }
  const p = el('div', { className: 'panel', style: 'display:none' });
  // Keep camera drag and the mouse stick from reacting to clicks inside the panel.
  p.addEventListener('pointerdown', (e) => e.stopPropagation());
  parent.appendChild(p);
  return p;
}
