'use client';

import { useEffect, useRef, useState } from 'react';
import type { Role } from '../lib/domain/models';
import { roleIdentities } from './identity-access';

export const openAIKeyStorage = 'mednote.openai.api-key';
const settingsEvent = 'mednote:open-settings';
export function openAppSettings() { window.dispatchEvent(new Event(settingsEvent)); }

export default function AppSettings({ role, pending, onRoleChange, onAccess, onRedaction }: {
  role: Role;
  pending: boolean;
  onRoleChange: (role: Role) => void;
  onAccess: () => void;
  onRedaction?: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [key, setKey] = useState('');
  const [status, setStatus] = useState('');
  function open() {
    setKey('');
    try { setStatus(localStorage.getItem(openAIKeyStorage) ? 'Key saved on this browser.' : ''); }
    catch { setStatus('Browser storage is unavailable.'); }
    dialog.current?.showModal();
  }
  useEffect(() => {
    window.addEventListener(settingsEvent, open);
    return () => window.removeEventListener(settingsEvent, open);
  }, []);
  return <>
    <button className="app-settings-trigger" aria-label="Settings" title="Settings" onClick={open}>
      <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
        <path d="m10 3-.6 2.2-2 .9-2-.9-2 3.5 1.7 1.5v2.4l-1.7 1.5 2 3.5 2.1-.8 1.9 1.1.6 2.1h4l.6-2.1 1.9-1.1 2.1.8 2-3.5-1.7-1.5v-2.4l1.7-1.5-2-3.5-2 .9-2-.9L14 3z"/><circle cx="12" cy="11.5" r="3"/>
      </svg>
    </button>
    <dialog ref={dialog} className="app-settings-dialog" aria-labelledby="app-settings-title" onClose={() => setKey('')}>
      <header><h2 id="app-settings-title">Settings</h2><button className="quiet-button" onClick={() => dialog.current?.close()} aria-label="Close settings">×</button></header>
      <section className="app-settings-section">
        <h3>Viewing as</h3>
        <div className="app-settings-roles">
          {roleIdentities.map((identity) => <button key={identity.role} type="button" className="quiet-button" disabled={pending} aria-pressed={identity.role === role} onClick={() => {
            dialog.current?.close();
            if (identity.role !== role) onRoleChange(identity.role);
          }}><strong>{identity.label}</strong><span>{identity.name}</span></button>)}
        </div>
      </section>
      <section className="app-settings-section">
        <h3>Demo tools</h3>
        <div className="app-settings-actions">
          <button className="quiet-button" onClick={() => { dialog.current?.close(); onAccess(); }}>Identity &amp; access</button>
          {onRedaction && <button className="quiet-button" onClick={() => { dialog.current?.close(); onRedaction(); }}>PHI redaction</button>}
        </div>
      </section>
      {role === 'clinician' && <form className="app-settings-section" onSubmit={(event) => {
        event.preventDefault();
        if (!/^sk-[A-Za-z0-9_-]{10,512}$/.test(key.trim())) return setStatus('Enter a valid OpenAI API key.');
        try {
          localStorage.setItem(openAIKeyStorage, key.trim());
          setKey('');
          setStatus('Key saved on this browser.');
        } catch { setStatus('Browser storage is unavailable.'); }
      }}>
        <label htmlFor="openai-key">OpenAI API key</label>
        <input id="openai-key" type="password" autoComplete="off" value={key} onChange={(event) => setKey(event.target.value)} />
        <div className="app-settings-actions">
          <button className="primary-button" type="submit">Save key</button>
          <button className="quiet-button" type="button" onClick={() => {
            try { localStorage.removeItem(openAIKeyStorage); setKey(''); setStatus('Key removed.'); }
            catch { setStatus('Browser storage is unavailable.'); }
          }}>Remove key</button>
        </div>
        {status && <small role="status">{status}</small>}
      </form>}
    </dialog>
  </>;
}
