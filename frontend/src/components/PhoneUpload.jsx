import { useEffect, useRef, useState } from 'react';
import { QrCode, X } from 'lucide-react';
import QRCode from 'qrcode';
import { api, errorMessage } from '../services/api';
import { Button } from './UI';

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '0.0.0.0'];

// A phone cannot open "localhost", so swap in this computer's Wi-Fi address.
function phoneUrl({ path, public_base: publicBase }, ip) {
  if (publicBase) return `${publicBase}${path}`;
  const { protocol, hostname, port } = window.location;
  const host = LOCAL_HOSTS.includes(hostname) && ip ? ip : hostname;
  return `${protocol}//${host}${port ? `:${port}` : ''}${path}`;
}

// Confirms that the upload page is reachable through this website before showing a code.
async function uploadPageWorks(path) {
  try {
    const response = await fetch(`${path}?check=1`, { cache: 'no-store' });
    return (await response.text()).includes('<title>Theadal upload</title>');
  } catch {
    return false;
  }
}

export default function PhoneUpload({ onUploaded }) {
  const [session, setSession] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [opened, setOpened] = useState(false);
  const done = useRef(onUploaded);
  done.current = onUploaded;

  const show = async (data, ip) => {
    const url = phoneUrl(data, ip);
    const image = await QRCode.toDataURL(url, { width: 440, margin: 2 });
    setOpened(false);
    setSession({ ...data, ip, url, image });
  };

  const start = async () => {
    setBusy(true); setError('');
    try {
      const { data } = await api.post('/uploads/phone-session/');
      if (!data.public_base && !(await uploadPageWorks(data.path))) {
        setError('The upload page is not reachable. Restart both servers (npm run dev and python manage.py runserver), then try again.');
        return;
      }
      const ips = data.lan_ips || [];
      if (!data.public_base && LOCAL_HOSTS.includes(window.location.hostname) && !ips.length) {
        setError('This computer has no Wi-Fi or network address. Connect it to the same Wi-Fi as your phone and try again.');
        return;
      }
      await show(data, ips[0]);
    } catch (problem) { setError(errorMessage(problem)); }
    finally { setBusy(false); }
  };

  useEffect(() => {
    if (!session) return undefined;
    let active = true;
    let timer;
    const poll = async () => {
      try {
        const { data } = await api.get('/uploads/phone-session/', { params: { token: session.token } });
        if (!active) return;
        if (data.status === 'uploaded') { setSession(null); done.current(data.resume); return; }
        if (data.status === 'opened') setOpened(true);
        if (data.status === 'expired') { setSession(null); setError('That QR code expired. Please create a new one.'); return; }
      } catch { /* Try again on the next tick. */ }
      if (active) timer = window.setTimeout(poll, 2500);
    };
    timer = window.setTimeout(poll, 2500);
    return () => { active = false; window.clearTimeout(timer); };
  }, [session]);

  return <div className="phone-upload">
    <div className="phone-upload-row">
      <div><strong>File on your phone?</strong><span>Scan a QR code and upload it straight to this resume builder.</span></div>
      {session
        ? <Button type="button" variant="outline" className="button-small" onClick={() => setSession(null)}><X size={14} /> Close</Button>
        : <Button type="button" variant="outline" className="button-small" onClick={start} disabled={busy}><QrCode size={14} /> {busy ? 'Creating…' : 'Show QR code'}</Button>}
    </div>
    {error && <p className="phone-upload-error" role="alert">{error}</p>}
    {session && <div className="phone-upload-code">
      <img src={session.image} alt="QR code to upload a file from your phone" />
      <p>Scan with your phone camera. Phone and computer must be on the same Wi-Fi. The code works once, for 10 minutes.</p>
      <p role="status"><strong>{opened ? 'Phone connected. Choose your file on the phone.' : 'Waiting for your phone…'}</strong></p>
      {LOCAL_HOSTS.includes(window.location.hostname) && session.lan_ips?.length > 1 && <label className="phone-upload-network">Network address
        <select value={session.ip} onChange={event => show(session, event.target.value)}>{session.lan_ips.map(ip => <option key={ip} value={ip}>{ip}</option>)}</select>
      </label>}
      <small>{session.url}</small>
      {!opened && <details><summary>Page not opening on your phone?</summary><ul>
        <li>Turn off mobile data and join the same Wi-Fi as this computer.</li>
        <li>On Windows, allow Node.js through the firewall for both Private and Public networks.</li>
        <li>If more than one network address is listed above, try the next one.</li>
        <li>Office and college Wi-Fi often blocks devices from seeing each other. Use your phone’s hotspot and connect the computer to it.</li>
      </ul></details>}
    </div>}
  </div>;
}
