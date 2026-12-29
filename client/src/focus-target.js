// The target may be gone after a chat, menu or account change.
export function focusTarget(selector, options = undefined) {
 const element = document.querySelector(selector);
 if (element instanceof HTMLElement) element.focus(options);
}
