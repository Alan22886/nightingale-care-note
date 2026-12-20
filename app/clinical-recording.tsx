'use client';

import { useEffect, useRef, useState } from 'react';

const maxSeconds = 120;
const formats = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'];
const keyStorage = 'mednote.openai.api-key';

export default function ClinicalRecording({ patientId, role }: { patientId: string; role: 'clinician' | 'staff' }) {
  const [state, setState] = useState<'idle' | 'starting' | 'recording' | 'paused' | 'review'>('idle');
  const [seconds, setSeconds] = useState(0);
  const [audio, setAudio] = useState<Blob | null>(null);
  const [transcribed, setTranscribed] = useState(false);
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [transcript, setTranscript] = useState('');
  const [draft, setDraft] = useState('');
  const [keyInput, setKeyInput] = useState('');
  const [keyStatus, setKeyStatus] = useState('');
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const pending = useRef<AbortController | null>(null);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      pending.current?.abort();
      stream.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);
  useEffect(() => {
    if (preview) return () => URL.revokeObjectURL(preview);
  }, [preview]);
  useEffect(() => {
    if (state !== 'recording') return;
    if (seconds >= maxSeconds) {
      if (recorder.current?.state === 'recording') recorder.current.stop();
      return;
    }
    const timer = window.setTimeout(() => setSeconds(seconds + 1), 1000);
    return () => window.clearTimeout(timer);
  }, [seconds, state]);

  async function start() {
    setError('');
    setState('starting');
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        throw new Error('Microphone recording requires a supported browser on HTTPS or localhost.');
      }
      const input = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mounted.current) {
        input.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = input;
      const mimeType = formats.find((format) => MediaRecorder.isTypeSupported(format));
      if (!mimeType) throw new Error('This browser has no supported recording format.');
      const recording = new MediaRecorder(input, { mimeType, audioBitsPerSecond: 64_000 });
      recorder.current = recording;
      const chunks: Blob[] = [];
      let failed = false;
      recording.ondataavailable = ({ data }) => { if (data.size) chunks.push(data); };
      recording.onerror = () => {
        failed = true;
        input.getTracks().forEach((track) => track.stop());
        if (mounted.current) {
          setError('Recording was interrupted. Try again.');
          setState('idle');
        }
      };
      recording.onstop = () => {
        input.getTracks().forEach((track) => track.stop());
        if (!mounted.current || failed) return;
        const captured = new Blob(chunks, { type: recording.mimeType });
        if (!captured.size || captured.size > 4_000_000) {
          setError('Recording is empty or exceeds 4 MB. Try a shorter recording.');
          setState('idle');
          return;
        }
        setAudio(captured);
        setTranscribed(false);
        setPreview(URL.createObjectURL(captured));
        setState('review');
      };
      recording.start(250);
      setSeconds(0);
      setState('recording');
    } catch (reason) {
      stream.current?.getTracks().forEach((track) => track.stop());
      if (!mounted.current) return;
      setState('idle');
      setError(reason instanceof DOMException ? 'Microphone unavailable. Check browser permissions and try again.' : String((reason as Error).message));
    }
  }

  async function process(mode: 'transcribe' | 'draft') {
    if (mode === 'transcribe' && !audio) return;
    let apiKey: string | null;
    try {
      apiKey = localStorage.getItem(keyStorage);
    } catch {
      setError('This browser blocked access to the saved API key.');
      return;
    }
    if (!apiKey) {
      setError('Add your OpenAI API key in Settings.');
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError('');
    setDraft('');
    try {
      const headers: Record<string, string> = { 'x-patient-id': patientId, 'x-openai-api-key': apiKey };
      let body: BodyInit;
      if (mode === 'transcribe' && audio) {
        const form = new FormData();
        form.set('audio', audio, 'recording');
        body = form;
      } else {
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify({ transcript });
      }
      const response = await fetch('/api/voice', { method: 'POST', headers, body, signal: controller.signal });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error ?? 'Voice processing failed.');
      if (mode === 'transcribe') {
        setTranscript((notes) => [notes.trim(), result.transcript].filter(Boolean).join('\n\n').slice(0, 12_000));
        setTranscribed(true);
      }
      else setDraft(result.draft);
    } catch (reason) {
      if (!controller.signal.aborted) setError((reason as Error).message);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  if (role !== 'clinician') return <p>Microphone capture is available in the clinician workspace.</p>;
  return <div className="capture-ready clinical-recording">
    <details className="capture-options" onToggle={(event) => {
      if (!event.currentTarget.open) return;
      try {
        setKeyStatus(localStorage.getItem(keyStorage) ? 'Key saved on this browser.' : '');
      } catch {
        setKeyStatus('Browser storage is unavailable.');
      }
    }}>
      <summary>Settings</summary>
      <form onSubmit={(event) => {
        event.preventDefault();
        const key = keyInput.trim();
        if (!/^sk-[A-Za-z0-9_-]{10,512}$/.test(key)) {
          setKeyStatus('Enter a valid OpenAI API key.');
          return;
        }
        try {
          localStorage.setItem(keyStorage, key);
          setKeyInput('');
          setKeyStatus('Key saved on this browser.');
        } catch {
          setKeyStatus('Browser storage is unavailable.');
        }
      }}>
        <label htmlFor="openai-key">OpenAI API key</label>
        <input id="openai-key" type="password" autoComplete="off" value={keyInput} onChange={(event) => setKeyInput(event.target.value)} />
        <div className="record-controls">
          <button className="quiet-button" type="submit">Save key</button>
          <button className="quiet-button" type="button" onClick={() => {
            try {
              localStorage.removeItem(keyStorage);
              setKeyInput('');
              setKeyStatus('Key removed.');
            } catch {
              setKeyStatus('Browser storage is unavailable.');
            }
          }}>Remove key</button>
        </div>
      </form>
      {keyStatus && <small role="status">{keyStatus}</small>}
    </details>
    {error && <p role="alert">{error}</p>}
    {state === 'idle' && <button className="primary-button" disabled={busy} onClick={() => void start()}>Start recording</button>}
    {state === 'starting' && <p role="status">Waiting for microphone permission…</p>}
    {(state === 'recording' || state === 'paused') && <div className="record-controls">
      <span role="status">{state === 'paused' ? 'Paused' : 'Recording'} · {seconds}s</span>
      <button className="quiet-button" onClick={() => {
        if (recorder.current?.state === 'recording') { recorder.current.pause(); setState('paused'); }
        else if (recorder.current?.state === 'paused') { recorder.current.resume(); setState('recording'); }
      }}>{state === 'paused' ? 'Resume' : 'Pause'}</button>
      <button className="primary-button" onClick={() => {
        if (recorder.current && recorder.current.state !== 'inactive') recorder.current.stop();
      }}>Stop recording</button>
    </div>}
    {state === 'review' && <div className="capture-results">
      {audio && preview && <audio controls src={preview} aria-label="Recording playback" />}
      <div className="record-controls">
        <button className="primary-button" aria-label="Send recording" disabled={busy || !audio || transcribed} onClick={() => void process('transcribe')}>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m22 2-7 20-4-9-9-4 20-7ZM22 2 11 13" />
          </svg>
        </button>
        <button className="quiet-button" disabled={busy} onClick={() => {
          setAudio(null); setPreview(''); setError(''); setState('idle');
        }}>Discard recording</button>
      </div>
    </div>}
    {(state === 'idle' || state === 'review') && <div className="capture-results">
      <label htmlFor="voice-transcript">Consultation notes</label>
      <textarea id="voice-transcript" rows={6} maxLength={12_000} value={transcript} disabled={busy}
        placeholder="Type or paste notes here"
        onChange={(event) => { setTranscript(event.target.value); setDraft(''); }} />
      <button className="primary-button" disabled={busy || !transcript.trim()} onClick={() => void process('draft')}>Generate visit draft</button>
      {busy && <p role="status">Processing…</p>}
      {draft && <section className="draft-summary"><h3>Draft for clinician review</h3><p style={{ whiteSpace: 'pre-wrap' }}>{draft}</p></section>}
    </div>}
  </div>;
}
