// <auto-submit><form method="get">…</form></auto-submit>: submits the form as soon as a field changes, so
// filters apply straight away. The form's own submit button stays for pages without script.
class AutoSubmit extends HTMLElement {
  connectedCallback() {
    const form = this.querySelector('form');
    if (!form) return;
    form.addEventListener('change', () => form.requestSubmit());
    this.dataset.ready = '';
  }
}

customElements.define('auto-submit', AutoSubmit);
