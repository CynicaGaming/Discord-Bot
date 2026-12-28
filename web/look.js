// Runs before anything is drawn, so the page never flashes in the wrong colors.
{
  let wanted = null;
  try {
    wanted = localStorage.getItem('look');
  } catch {}
  if (wanted ? wanted === 'light' : matchMedia('(prefers-color-scheme: light)').matches) document.documentElement.dataset.light = '';
}
