/**
 * Sidebar (every page): the section links under "Dashboard" stay hidden until "Dashboard" or
 * the links themselves are hovered (or reached with the keyboard). Touch screens have no hover,
 * so there the arrow button next to "Dashboard" opens and closes them.
 */
(() => {
  const item = document.querySelector('.dashboard-nav');
  const sections = document.querySelector('.dashboard-sections');
  const toggle = document.querySelector('.dashboard-sections-toggle');
  if (!item || !sections || !toggle) {
    return;
  }

  const CLOSE_DELAY = 200; // ms; lets the mouse move from "Dashboard" down to the links
  const canHover = window.matchMedia('(hover: hover)');
  let closeTimer = null;
  let openedByToggle = false;

  const setOpen = open => {
    sections.classList.toggle('is-open', open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? 'Hide dashboard sections' : 'Show dashboard sections');
  };
  const open = () => {
    clearTimeout(closeTimer);
    setOpen(true);
  };
  const closeSoon = () => {
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => {
      if (!openedByToggle) {
        setOpen(false);
      }
    }, CLOSE_DELAY);
  };
  const isInside = element => item.contains(element) || sections.contains(element);

  for (const element of [item, sections]) {
    element.addEventListener('mouseenter', () => canHover.matches && open());
    element.addEventListener('mouseleave', () => canHover.matches && closeSoon());
    // Keyboard focus opens the links (a tap also focuses, so only count visible keyboard focus)
    element.addEventListener('focusin', event => event.target.matches(':focus-visible') && open());
    element.addEventListener('focusout', event => !isInside(event.relatedTarget) && closeSoon());
  }

  toggle.addEventListener('click', () => {
    clearTimeout(closeTimer);
    openedByToggle = !sections.classList.contains('is-open');
    setOpen(openedByToggle);
  });
})();
