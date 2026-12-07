// <pdf-download data-title="Survey - …"><a href="….pdf" download>Save as PDF</a></pdf-download>: downloads the PDF
// the server draws. If that fails (offline, signed out, a server error), it opens the print dialog instead, where
// "Save as PDF" gives the same slides. Without JS the link still downloads the server's PDF.
class PdfDownload extends HTMLElement {
  connectedCallback() {
    this.dataset.ready = '';
    this.link = this.querySelector('a[href]');
    this.link?.addEventListener('click', (event) => {
      event.preventDefault();
      this.download();
    });
  }

  async download() {
    if (this.dataset.state === 'busy') return;
    this.dataset.state = 'busy';
    this.link.setAttribute('aria-busy', 'true');
    try {
      const response = await fetch(this.link.href, { headers: { Accept: 'application/pdf' } });
      if (!response.ok || !response.headers.get('Content-Type')?.startsWith('application/pdf')) throw new Error(`PDF failed: ${response.status}`);
      const url = URL.createObjectURL(await response.blob());
      const save = Object.assign(document.createElement('a'), { href: url, download: `${this.title()}.pdf` });
      save.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      this.print();
    } finally {
      delete this.dataset.state;
      this.link.removeAttribute('aria-busy');
    }
  }

  title() {
    return (this.dataset.title ?? document.title).replace(/[\\/:*?"<>|]/g, '-');
  }

  // Browsers use the document title as the printed PDF's default file name.
  print() {
    const previous = document.title;
    document.title = this.title();
    addEventListener('afterprint', () => { document.title = previous; }, { once: true });
    print();
  }
}

customElements.define('pdf-download', PdfDownload);
