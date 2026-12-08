(() => {
  'use strict';
  if (window.DokeGuidedProgress) return;
  function update(root, step, total) {
    if (!root || !Number.isInteger(step) || !Number.isInteger(total) || total < 1 || step < 1 || step > total) return;
    const bar = root.querySelector('[data-guided-progress]');
    const count = root.querySelector('[data-guided-count]');
    if (bar) { bar.max = total; bar.value = step; }
    if (count) count.textContent = step + ' de ' + total;
  }
  window.DokeGuidedProgress = Object.freeze({ update });
})();
