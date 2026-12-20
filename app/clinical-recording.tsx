'use client';

import { useEffect, useRef, useState } from 'react';
import { openAIKeyStorage, openAppSettings } from './app-settings';

const maxSeconds = 120;
const formats = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'];
const clock = (seconds: number) => `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;

export default function ClinicalRecording({ patientId, role, onSaved }: { patientId: string; role: 'clinician' | 'staff'; onSaved: () => void }) {
  const [state, setState] = useState<'idle' | 'starting' | 'recording' | 'paused' | 'review'>('idle');
  const [seconds, setSeconds] = useState(0);
  const [audio, setAudio] = useState<Blob | null>(null);
  const [transcribed, setTranscribed] = useState(false);
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState<'transcribe' | 'draft' | 'save' | null>(null);
  const [error, setError] = useState('');
  const [transcript, setTranscript] = useState('');
  const [draft, setDraft] = useState('');
  const [reviewed, setReviewed] = useState(false);
  const [saved, setSaved] = useState(false);
  const [copyStatus, setCopyStatus] = useState('');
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

  async function process(mode: 'transcribe' | 'draft' | 'save') {
    if (mode === 'transcribe' && !audio) return;
    let apiKey: string | null;
    try {
      apiKey = mode === 'save' ? null : localStorage.getItem(openAIKeyStorage);
    } catch {
      setError('This browser blocked access to the saved API key.');
      return;
    }
    if (!apiKey && mode !== 'save') {
      openAppSettings();
      setError('Add an API key to continue.');
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setBusy(mode);
    setError('');
    setCopyStatus('');
    try {
      const headers: Record<string, string> = { 'x-patient-id': patientId };
      if (apiKey) headers['x-openai-api-key'] = apiKey;
      let body: BodyInit;
      if (mode === 'transcribe' && audio) {
        const form = new FormData();
        form.set('audio', audio, 'recording');
        body = form;
      } else {
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify(mode === 'save' ? { transcript, action: 'save', reviewed, draft } : { transcript });
      }
      const response = await fetch('/api/voice', { method: 'POST', headers, body, signal: controller.signal });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error ?? 'Voice processing failed.');
      if (mode === 'transcribe') {
        setTranscript((notes) => [notes.trim(), result.transcript].filter(Boolean).join('\n\n').slice(0, 12_000));
        setTranscribed(true);
        setDraft('');
      }
      else if (mode === 'save') { setSaved(true); onSaved(); }
      else { setDraft(result.draft); setReviewed(false); setSaved(false); }
    } catch (reason) {
      if (!controller.signal.aborted) setError((reason as Error).message);
    } finally {
      if (!controller.signal.aborted) setBusy(null);
    }
  }

  if (role !== 'clinician') return <p>Microphone capture is available in the clinician workspace.</p>;
  return <div className="clinical-recording">
    {error && <p className="recording-error" role="alert">{error}</p>}
    <section className="recording-card" data-state={state}>
      <div className="recording-heading">
        <div className="recording-mic" aria-hidden="true"><svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.7"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M6 11v1a6 6 0 0 0 12 0v-1M12 18v3m-3 0h6" strokeLinecap="round"/></svg></div>
        <div><h3>Voice recording</h3><span>{state === 'review' ? (transcribed ? 'Transcript added to notes' : 'Ready to send') : state === 'paused' ? 'Paused' : state === 'recording' ? 'Recording' : 'Up to 2 minutes'}</span></div>
        <time>{clock(seconds)}</time>
      </div>
    {state === 'idle' && <button className="primary-button recording-start" disabled={Boolean(busy)} onClick={() => void start()}>Start recording</button>}
    {state === 'starting' && <p role="status">Waiting for microphone permission…</p>}
    {(state === 'recording' || state === 'paused') && <div className="record-controls">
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
        {!transcribed && <button className="primary-button recording-send" aria-label="Send recording" title="Send recording" disabled={Boolean(busy) || !audio} onClick={() => void process('transcribe')}>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m22 2-7 20-4-9-9-4 20-7ZM22 2 11 13" />
          </svg>
        </button>}
        <button className="quiet-button" disabled={Boolean(busy)} onClick={() => {
          setAudio(null); setPreview(''); setError(''); setSeconds(0); setState('idle');
        }}>{transcribed ? 'Record another clip' : 'Discard recording'}</button>
      </div>
      {busy === 'transcribe' && <p className="recording-progress" role="status">Transcribing recording…</p>}
    </div>}
    </section>
    <section className="recording-editor">
      <label htmlFor="voice-transcript">Consultation notes</label>
      <textarea id="voice-transcript" rows={6} maxLength={12_000} value={transcript} disabled={Boolean(busy)}
        placeholder="Type or paste notes here"
        onChange={(event) => { setTranscript(event.target.value); setDraft(''); setCopyStatus(''); }} />
      <div className="recording-editor-actions">
        <span>{transcript.length.toLocaleString('en-US')} / 12,000</span>
        <button className="primary-button" disabled={Boolean(busy) || !transcript.trim() || !['idle', 'review'].includes(state)} onClick={() => void process('draft')}>{busy === 'draft' ? 'Generating…' : 'Generate visit draft'}</button>
      </div>
      {busy === 'draft' && <span className="sr-only" role="status">Generating visit draft</span>}
    </section>
    {draft && <section className="recording-draft">
      <div><h3>Draft for clinician review</h3><button className="quiet-button" onClick={async () => {
        try { await navigator.clipboard.writeText(draft); setCopyStatus('Copied'); }
        catch { setCopyStatus('Copy unavailable'); }
      }}>{copyStatus || 'Copy draft'}</button></div>
      <textarea aria-label="Edit draft" rows={7} value={draft} maxLength={12_000} disabled={Boolean(busy) || saved} onChange={(event) => {
        setDraft(event.target.value); setReviewed(false); setCopyStatus('');
      }} />
      {saved ? <p role="status">Saved to the internal timeline.</p> : <>
        <label className="recording-review"><input type="checkbox" checked={reviewed} disabled={Boolean(busy)} onChange={(event) => setReviewed(event.target.checked)} /> I checked this draft against the consultation notes.</label>
        <button className="primary-button" disabled={Boolean(busy) || !reviewed || !draft.trim() || !['idle', 'review'].includes(state)} onClick={() => void process('save')}>{busy === 'save' ? 'Saving…' : 'Save internal draft'}</button>
      </>}
    </section>}
  </div>;
}
