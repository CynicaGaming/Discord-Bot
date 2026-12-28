// Runs before anything is drawn, so the page never flashes in the wrong colors.
{
  let wanted = null;
  let motion = null;
  try {
    wanted = localStorage.getItem('look');
    motion = localStorage.getItem('motion');
  } catch {}
  if (wanted ? wanted === 'light' : matchMedia('(prefers-color-scheme: light)').matches) document.documentElement.dataset.light = '';
  // Without a choice here, the device's own setting counts.
  if (motion ? motion === 'off' : matchMedia('(prefers-reduced-motion: reduce)').matches) document.documentElement.dataset.still = '';
}
