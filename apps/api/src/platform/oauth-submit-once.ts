// Press feedback for OAuth form buttons; see oauth-consent.ts.
export const PRESS_STYLES = `<style>
    button { transition: transform 80ms ease, filter 80ms ease; touch-action: manipulation;
      -webkit-tap-highlight-color: transparent; }
    button:active:not(:disabled) { transform: scale(0.97); filter: brightness(0.85); }
    button:focus-visible { outline: 2px solid var(--turquoise); outline-offset: 2px; }
    button:disabled { opacity: 0.6; cursor: progress; }
  </style>`;

// Locks submit buttons after the first submit; keeps the pressed value.
export function submitOnceScript(formId: string): string {
  return `<script>
(function () {
  var form = document.getElementById(${JSON.stringify(formId)});
  if (!form) return;
  var buttons = form.querySelectorAll('button[type="submit"]');
  form.addEventListener('submit', function (event) {
    if (form.getAttribute('data-sent')) { event.preventDefault(); return; }
    var pressed = event.submitter;
    if (!pressed || !pressed.name) return;
    form.setAttribute('data-sent', '1');
    var copy = document.createElement('input');
    copy.type = 'hidden';
    copy.name = pressed.name;
    copy.value = pressed.value;
    copy.setAttribute('data-submitter-copy', '');
    form.appendChild(copy);
    for (var i = 0; i < buttons.length; i++) buttons[i].disabled = true;
    var busy = pressed.getAttribute('data-busy');
    if (busy) {
      pressed.setAttribute('data-label', pressed.textContent);
      pressed.textContent = busy;
    }
  });
  window.addEventListener('pageshow', function (event) {
    if (!event.persisted) return;
    form.removeAttribute('data-sent');
    var copies = form.querySelectorAll('[data-submitter-copy]');
    for (var i = 0; i < copies.length; i++) copies[i].remove();
    for (var j = 0; j < buttons.length; j++) {
      buttons[j].disabled = false;
      var label = buttons[j].getAttribute('data-label');
      if (label !== null) {
        buttons[j].textContent = label;
        buttons[j].removeAttribute('data-label');
      }
    }
  });
})();
</script>`;
}
