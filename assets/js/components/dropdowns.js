(function () {
  'use strict';

  const selector = '[data-doke-dropdown]';
  const itemSelector = '[role="option"], [role="menuitem"]';

  function closeDropdown(dropdown, returnFocus) {
    const trigger = dropdown.querySelector('[data-doke-dropdown-trigger]');
    dropdown.classList.remove('is-open');
    trigger?.setAttribute('aria-expanded', 'false');
    if (returnFocus) trigger?.focus();
  }

  function closeOthers(current) {
    document.querySelectorAll(`${selector}.is-open`).forEach((dropdown) => {
      if (dropdown !== current) closeDropdown(dropdown, false);
    });
  }

  function placeMenu(dropdown, menu) {
    const anchor = dropdown.getBoundingClientRect();
    const width = menu.offsetWidth;
    const height = menu.offsetHeight;
    const viewport = document.documentElement;
    const above = anchor.top;
    const below = viewport.clientHeight - anchor.bottom;
    const left = anchor.right - width;
    const right = anchor.left + width;
    const rtl = getComputedStyle(dropdown).direction === 'rtl';
    const needsStart = rtl ? right > viewport.clientWidth - 8 && left >= 8
      : left < 8 && right <= viewport.clientWidth - 8;
    menu.toggleAttribute('data-align-start', needsStart);
    menu.toggleAttribute('data-side-above', below < height + 12 && above > below);
  }

  document.querySelectorAll(selector).forEach((dropdown) => {
    const trigger = dropdown.querySelector('[data-doke-dropdown-trigger]');
    const menu = dropdown.querySelector('[data-doke-dropdown-menu]');
    if (!trigger || !menu) return;

    const items = () => Array.from(menu.querySelectorAll(itemSelector))
      .filter(item => !item.matches(':disabled, [aria-disabled="true"]') && !item.closest('[hidden]'));

    function openDropdown(fromEnd = false) {
      closeOthers(dropdown);
      dropdown.classList.add('is-open');
      trigger.setAttribute('aria-expanded', 'true');
      placeMenu(dropdown, menu);
      items().at(fromEnd ? -1 : 0)?.focus({ preventScroll: true });
    }

    trigger.addEventListener('click', () => {
      if (dropdown.classList.contains('is-open')) closeDropdown(dropdown, false);
      else openDropdown();
    });

    menu.addEventListener('click', (event) => {
      const item = event.target.closest(itemSelector);
      if (!item || item.matches(':disabled, [aria-disabled="true"]')) return;
      if (item.matches('[role="option"]')) {
        menu.querySelectorAll('[role="option"]').forEach((option) => {
          const selected = option === item;
          option.classList.toggle('is-selected', selected);
          option.setAttribute('aria-selected', String(selected));
        });
        const value = trigger.querySelector('[data-doke-dropdown-value]');
        if (value) value.textContent = item.dataset.value || item.textContent.trim();
      }
      closeDropdown(dropdown, true);
    });

    dropdown.addEventListener('focusout', (event) => {
      if (event.relatedTarget && !dropdown.contains(event.relatedTarget)) closeDropdown(dropdown, false);
    });

    dropdown.addEventListener('keydown', (event) => {
      const isOpen = dropdown.classList.contains('is-open');
      if (event.key === 'Escape' && isOpen) {
        event.preventDefault();
        event.stopPropagation();
        closeDropdown(dropdown, true);
        return;
      }
      const { key } = event;
      if (key !== 'ArrowUp' && key !== 'ArrowDown' && (!isOpen || (key !== 'Home' && key !== 'End'))) return;
      event.preventDefault();
      if (!isOpen) {
        openDropdown(key === 'ArrowUp');
        return;
      }
      const available = items();
      if (!available.length) return;
      const focused = available.indexOf(document.activeElement);
      const delta = key === 'ArrowDown' ? 1 : -1;
      const next = focused < 0 ? (delta === 1 ? 0 : available.length - 1)
        : (focused + delta + available.length) % available.length;
      available.at(key === 'Home' ? 0 : key === 'End' ? -1 : next).focus();
    });
  });

  document.addEventListener('pointerdown', (event) => {
    closeOthers(event.target.closest(selector));
  });

  window.addEventListener('resize', () => closeOthers(null));
})();
