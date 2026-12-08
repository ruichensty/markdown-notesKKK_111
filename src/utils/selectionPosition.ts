export function getSelectionToolbarPosition(textarea: HTMLTextAreaElement): {
  left: number;
  top: number;
} {
  const mirror = document.createElement("div");
  const computed = getComputedStyle(textarea);
  for (const key of [
    "font-family",
    "font-size",
    "font-weight",
    "line-height",
    "letter-spacing",
    "padding",
    "border",
    "box-sizing",
    "tab-size",
    "word-break",
  ])
    mirror.style.setProperty(key, computed.getPropertyValue(key));
  Object.assign(mirror.style, {
    position: "fixed",
    visibility: "hidden",
    pointerEvents: "none",
    left: "0",
    top: "0",
    width: `${textarea.getBoundingClientRect().width}px`,
    whiteSpace: "pre-wrap",
    overflowWrap: "break-word",
  });
  mirror.textContent = textarea.value.slice(0, textarea.selectionEnd);
  const marker = document.createElement("span");
  marker.textContent = "\u200b";
  mirror.appendChild(marker);
  document.body.appendChild(mirror);
  try {
    const bounds = textarea.getBoundingClientRect();
    const x = bounds.left + marker.offsetLeft - textarea.scrollLeft;
    const y = bounds.top + marker.offsetTop - textarea.scrollTop;
    return {
      left: Math.max(8, Math.min(x, window.innerWidth - 328)),
      top: Math.max(8, Math.min(y < bounds.top + 48 ? y + 28 : y - 44, window.innerHeight - 90)),
    };
  } finally {
    mirror.remove();
  }
}
