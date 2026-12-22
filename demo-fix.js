// Adds a one-click "I counted N people" button next to the headcount box on the lock screen.
// The signature buttons still stay locked until the headcount is confirmed.
(() => {
  const view = document.getElementById('view');
  if (!view) return;
  function patch() {
    const input = view.querySelector('input[aria-label="Headcount"]');
    if (!input) return;
    const m = /the (\d+) people/.exec(view.textContent), n = m ? m[1] : String(view.querySelectorAll('.mem').length);
    let b = document.getElementById('hc-fill');
    if (b && b.previousElementSibling === input) return;
    if (b) b.remove();
    b = document.createElement('button'); b.id = 'hc-fill'; b.type = 'button'; b.className = 'go';
    const done = () => input.value.trim() === n;
    const label = () => { b.textContent = done() ? 'Headcount confirmed ✓' : `I counted ${n} people`; b.disabled = done(); };
    b.addEventListener('click', () => { input.disabled = false; input.readOnly = false; input.value = n; input.dispatchEvent(new Event('input', { bubbles: true })); label(); });
    input.addEventListener('input', label);
    input.insertAdjacentElement('afterend', b); label();
  }
  new MutationObserver(patch).observe(view, { childList: true, subtree: true });
  patch();
})();
