/**
 * Enable declarative `closedby="any"` light-dismiss fallback for browsers (e.g. Safari)
 * that do not yet support HTMLDialogElement.prototype.closedBy.
 */
export function wireLightDismissFallback(dialog: HTMLDialogElement): void {
  if ("closedBy" in HTMLDialogElement.prototype) return;
  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    const inside =
      rect.top <= event.clientY &&
      event.clientY <= rect.top + rect.height &&
      rect.left <= event.clientX &&
      event.clientX <= rect.left + rect.width;
    if (inside) return;
    dialog.close();
  });
}
