export function syncMarkdownPanes(editor: HTMLTextAreaElement, preview: HTMLElement) {
  const expected = new Map<HTMLElement, number>();
  let source: HTMLElement = editor;
  let frame = 0;
  const align = () => {
    frame = 0;
    const target = source === editor ? preview : editor;
    const range = source.scrollHeight - source.clientHeight;
    const destination = target.scrollHeight - target.clientHeight;
    if (!source.clientHeight || !target.clientHeight || range <= 0 || destination <= 0) return;
    const next = Math.max(0, Math.min(1, source.scrollTop / range)) * destination;
    if (Math.abs(target.scrollTop - next) < 1) return;
    target.scrollTop = next;
    expected.set(target, target.scrollTop);
  };
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(align);
  };
  const scroll = (event: Event) => {
    const pane = event.currentTarget as HTMLElement;
    const previous = expected.get(pane);
    expected.delete(pane);
    if (previous !== undefined && Math.abs(previous - pane.scrollTop) < 1) return;
    source = pane;
    schedule();
  };
  editor.addEventListener("scroll", scroll, { passive: true });
  preview.addEventListener("scroll", scroll, { passive: true });
  const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
  resize?.observe(editor);
  resize?.observe(preview);
  if (preview.firstElementChild) resize?.observe(preview.firstElementChild);
  schedule();
  return () => {
    cancelAnimationFrame(frame);
    resize?.disconnect();
    editor.removeEventListener("scroll", scroll);
    preview.removeEventListener("scroll", scroll);
  };
}
