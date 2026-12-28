// Long lists: only the rows on screen exist. Every list, menu and table in the app is one of these.
const EXTRA = 6;

/**
 * count: how many rows. size: their height in pixels, the same for all. draw(index): makes a row.
 * seen(first, last): called with what is on screen, to load more.
 */
export function virtual(scroller, { count, size, draw, seen, role = 'presentation' }) {
  const box = document.createElement('div');
  box.className = 'virtual';
  box.setAttribute('role', role);
  scroller.append(box);
  const rows = new Map();
  let waiting = 0;
  let top = 0;

  function show() {
    waiting = 0;
    if (!scroller.clientHeight) return;
    top = box.offsetTop;
    const from = Math.max(0, scroller.scrollTop - top);
    const first = Math.max(0, Math.floor(from / size) - EXTRA);
    const last = Math.min(count - 1, Math.ceil((from + scroller.clientHeight) / size) + EXTRA);
    for (const [index, row] of rows) if ((index < first || index > last) && !row.contains(document.activeElement)) (row.remove(), rows.delete(index));
    for (let i = first; i <= last; i++) if (!rows.has(i)) place(i);
    if (last >= first) seen?.(first, last);
  }
  function place(index) {
    const row = draw(index);
    row.classList.add('vrow');
    row.style.top = `${index * size}px`;
    row.style.height = `${size}px`;
    rows.get(index)?.remove();
    rows.set(index, row);
    // In order, so that Tab and screen readers go down the list.
    const next = [...rows.keys()].filter((i) => i > index).sort((a, b) => a - b)[0];
    box.insertBefore(row, next === undefined ? null : rows.get(next));
    return row;
  }
  const later = () => (waiting ||= requestAnimationFrame(show));
  scroller.addEventListener('scroll', later, { passive: true });
  const watch = new ResizeObserver(later);
  watch.observe(scroller);

  const list = {
    box,
    row: (index) => rows.get(index),
    rows: () => [...rows.entries()].sort(([a], [b]) => a - b).map(([, row]) => row),
    /** Starts over, with another count, height or order. */
    reset(changes = {}) {
      if (changes.count !== undefined) count = changes.count;
      if (changes.size) size = changes.size;
      for (const row of rows.values()) row.remove();
      rows.clear();
      box.style.height = `${count * size}px`;
      show();
    },
    /** Draws these again, now that there is something to show. */
    refresh(first, last) {
      const fresh = [];
      for (let i = first; i <= last; i++) if (rows.has(i)) fresh.push(place(i));
      return fresh;
    },
    reveal(index) {
      const from = top + index * size;
      if (from < scroller.scrollTop) scroller.scrollTop = from;
      else if (from + size > scroller.scrollTop + scroller.clientHeight) scroller.scrollTop = from + size - scroller.clientHeight;
      show();
    },
    drawn: () => rows.size,
    stop: () => watch.disconnect(),
  };
  box.style.height = `${count * size}px`;
  later();
  return list;
}
