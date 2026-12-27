import { useEffect, useState, type ReactNode } from 'react';
import QRCode from 'qrcode';

/**
 * An admit-card style ticket: link, copy, WhatsApp and share on the left; a scannable QR on the stub.
 * The QR is drawn in the browser, so the link never goes to another service.
 */
export function Ticket({ kicker, title, children, url, message, file }: {
  kicker: string; title: string; children?: ReactNode; url: string; message: string; file: string;
}) {
  const [svg, setSvg] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    QRCode.toString(url, { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#1f1c17', light: '#0000' } }).then(setSvg);
  }, [url]);

  async function copy() {
    try { await navigator.clipboard.writeText(url); } catch { /* old browsers: the link is visible to copy by hand */ }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }
  async function download() {
    const href = await QRCode.toDataURL(url, { width: 720, margin: 2, color: { dark: '#1f1c17', light: '#fffdf8' } });
    Object.assign(document.createElement('a'), { href, download: `${file}.png` }).click();
  }
  const text = `${message} ${url}`;

  return (
    <div className="ticket">
      <div className="ticket-main">
        <span className="ticket-kicker">{kicker}</span>
        <h2>{title}</h2>
        {children}
        <div className="ticket-link">
          <code title={url}>{url.replace(/^https?:\/\//, '')}</code>
          <button className={copied ? 'copied' : 'primary'} onClick={copy} aria-live="polite">{copied ? '✓ Copied' : 'Copy'}</button>
        </div>
        <div className="ticket-actions">
          <a className="button wa" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">WhatsApp</a>
          {'share' in navigator && <button onClick={() => navigator.share({ text: message, url }).catch(() => {})}>Share…</button>}
        </div>
      </div>
      <div className="ticket-stub">
        <div className="qr" role="img" aria-label={`QR code for ${url}`} dangerouslySetInnerHTML={{ __html: svg }} />
        <small>Scan to open</small>
        <button onClick={download}>Download QR</button>
      </div>
    </div>
  );
}
