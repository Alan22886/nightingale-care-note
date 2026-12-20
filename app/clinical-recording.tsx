'use client';

import { useEffect, useRef, useState } from 'react';
import { openAIKeyStorage, openAppSettings } from './app-settings';
import { MicrophoneIcon } from './reviewed-consultation';

const formats = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'];
const clock = (seconds: number) => `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;

function RecordingPlayback({ preview, seconds }: { preview: string; seconds: number }) {
  const player = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(seconds);
  const [playbackError, setPlaybackError] = useState(false);
  return <div className="recording-playback">
    <audio ref={player} src={preview} preload="metadata" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
      onEnded={() => setPlaying(false)} onError={() => setPlaybackError(true)}
      onTimeUpdate={(event) => setPosition(event.currentTarget.currentTime)}
      onDurationChange={(event) => { if (Number.isFinite(event.currentTarget.duration)) setDuration(event.currentTarget.duration); }} />
    <button className="quiet-button recording-icon-button" aria-label={playing ? 'Pause playback' : 'Play recording'} onClick={() => {
      const audio = player.current;
      if (!audio) return;
      if (audio.paused) void audio.play().catch(() => setPlaybackError(true));
      else audio.pause();
    }}>
      <svg viewBox="0 0 20 20" width="18" height="18" fill="currentColor" aria-hidden="true">
        {playing ? <path d="M5 4h3v12H5zm7 0h3v12h-3z"/> : <path d="M6 3.5v13L16 10z"/>}
      </svg>
    </button>
    <input type="range" aria-label="Playback position" min={0} max={Math.max(0.1, duration, position)} step={0.1} value={position} onChange={(event) => {
      if (player.current) player.current.currentTime = Number(event.target.value);
    }} />
    <span>{clock(Math.floor(position))} / {clock(Math.ceil(Math.max(duration, position)))}</span>
    {playbackError && <small role="status">Playback unavailable. Try recording again.</small>}
  </div>;
}

export type RecordingActivity = 'idle' | 'recording' | 'paused' | 'ready';

export default function ClinicalRecording({ patientId, role, onSaved, onActivityChange }: { patientId: string; role: 'clinician' | 'staff'; onSaved: () => void; onActivityChange?: (activity: RecordingActivity) => void }) {
  const [state, setState] = useState<'idle' | 'starting' | 'recording' | 'paused' | 'review'>('idle');
  const [seconds, setSeconds] = useState(0);
  const [audio, setAudio] = useState<Blob | null>(null);
  const [transcribed, setTranscribed] = useState(false);
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState<'transcribe' | 'draft' | 'save' | null>(null);
  const [error, setError] = useState('');
  const [recordingError, setRecordingError] = useState('');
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
    onActivityChange?.(state === 'review' ? 'ready' : state === 'starting' ? 'idle' : state);
  }, [onActivityChange, state]);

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
    const timer = window.setInterval(() => setSeconds((elapsed) => elapsed + 1), 1000);
    return () => window.clearTimeout(timer);
  }, [state]);

  async function start() {
    setError('');
    setRecordingError('');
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
        if (!captured.size) {
          setError('No audio was recorded. Check your microphone and try again.');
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
      if (mode === 'transcribe') setRecordingError('Add an API key in Settings, then send this clip again.');
      else setError('Add an API key to continue.');
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setBusy(mode);
    setError('');
    if (mode === 'transcribe') setRecordingError('');
    setCopyStatus('');
    try {
      const headers: Record<string, string> = { 'x-patient-id': patientId };
      if (apiKey) headers['x-openai-api-key'] = apiKey;
      async function request(body: BodyInit, json: boolean) {
        const response = await fetch('/api/voice', { method: 'POST',
          headers: json ? { ...headers, 'Content-Type': 'application/json' } : headers,
          body, signal: controller.signal });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error ?? (response.status === 413
          ? json ? 'These notes could not be sent together. Your text is still here.' : 'This recording could not be sent as one clip. Your recording is still here.'
          : 'Voice processing failed.'));
        return result;
      }
      let notes = transcript;
      if (audio && !transcribed && mode !== 'save') {
        setBusy('transcribe');
        setRecordingError('');
        const form = new FormData();
        form.set('audio', audio, 'recording');
        try {
          const result = await request(form, false);
          notes = [notes.trim(), result.transcript].filter(Boolean).join('\n\n');
        } catch (reason) {
          if (!controller.signal.aborted) {
            const message = (reason as Error).message;
            setRecordingError(message === 'No speech was transcribed.'
              ? 'No speech detected. Play the clip to check it, then record again or use your typed notes.'
              : message);
          }
          return;
        }
        setTranscript(notes);
        setTranscribed(true);
        setDraft('');
        if (mode === 'transcribe') return;
      }
      setBusy(mode);
      const result = await request(JSON.stringify(mode === 'save'
        ? { transcript: notes, action: 'save', reviewed, draft }
        : { transcript: notes }), true);
      if (mode === 'save') { setSaved(true); onSaved(); }
      else { setDraft(result.draft); setReviewed(false); setSaved(false); }
    } catch (reason) {
      if (!controller.signal.aborted) {
        const message = (reason as Error).message;
        if (mode === 'transcribe') setRecordingError(message === 'No speech was transcribed.'
          ? 'No speech detected. Play the clip to check it, then record again or type your notes below.'
          : message);
        else setError(message);
      }
    } finally {
      if (!controller.signal.aborted) setBusy(null);
    }
  }

  if (role !== 'clinician') return <p>Microphone capture is available in the clinician workspace.</p>;
  return <div className="clinical-recording">
    {error && <p className="recording-error" role="alert">{error}</p>}
    <section className="recording-card" data-state={state}>
      <div className="recording-heading">
        <div className="recording-mic"><MicrophoneIcon /></div>
        <div><h3>Voice recording</h3>{state !== 'idle' && state !== 'starting' && <span>{state === 'review' ? (transcribed ? 'Added to notes' : busy === 'transcribe' ? 'Transcribing…' : recordingError ? 'Needs attention' : 'Ready to send') : state === 'paused' ? 'Paused' : 'Recording'}</span>}</div>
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
      {audio && preview && <RecordingPlayback key={preview} preview={preview} seconds={seconds} />}
      {recordingError && <p className="recording-inline-error" role="alert">{recordingError}</p>}
      <div className="record-controls recording-clip-actions">
        <button className="quiet-button" disabled={Boolean(busy)} onClick={() => {
          setAudio(null); setPreview(''); setSeconds(0);
          void start();
        }}>Record again</button>
        {!transcribed && transcript.trim() && <button className="quiet-button" disabled={Boolean(busy)} onClick={() => {
          setAudio(null); setPreview(''); setSeconds(0); setRecordingError(''); setState('idle');
        }}>Use notes only</button>}
        {!transcribed && <button className="primary-button recording-send" aria-label="Send recording" title="Send recording" disabled={Boolean(busy) || !audio} onClick={() => void process('transcribe')}>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m22 2-7 20-4-9-9-4 20-7ZM22 2 11 13" />
          </svg>
        </button>}
      </div>
      {busy === 'transcribe' && <p className="recording-progress" role="status">Transcribing recording…</p>}
    </div>}
    </section>
    <section className="recording-editor">
      <label htmlFor="voice-transcript">Consultation notes</label>
      <textarea id="voice-transcript" rows={6} value={transcript} disabled={Boolean(busy)}
        placeholder="Type or paste notes here"
        onChange={(event) => { setTranscript(event.target.value); setDraft(''); setCopyStatus(''); }} />
      <div className="recording-editor-actions">
        <button className="primary-button" disabled={Boolean(busy) || (!transcript.trim() && !audio) || !['idle', 'review'].includes(state)} onClick={() => void process('draft')}>{busy === 'draft' ? 'Generating…' : 'Generate visit draft'}</button>
      </div>
      {busy === 'draft' && <span className="sr-only" role="status">Generating visit draft</span>}
    </section>
    {draft && <section className="recording-draft">
      <div><h3>Draft for clinician review</h3><button className="quiet-button" onClick={async () => {
        try { await navigator.clipboard.writeText(draft); setCopyStatus('Copied'); }
        catch { setCopyStatus('Copy unavailable'); }
      }}>{copyStatus || 'Copy draft'}</button></div>
      <textarea aria-label="Edit draft" rows={7} value={draft} disabled={Boolean(busy) || saved} onChange={(event) => {
        setDraft(event.target.value); setReviewed(false); setCopyStatus('');
      }} />
      {saved ? <p role="status">Saved to the internal timeline.</p> : <>
        <label className="recording-review"><input type="checkbox" checked={reviewed} disabled={Boolean(busy)} onChange={(event) => setReviewed(event.target.checked)} /> I checked this draft against the consultation notes.</label>
        <button className="primary-button" disabled={Boolean(busy) || !reviewed || !draft.trim() || !['idle', 'review'].includes(state) || Boolean(audio && !transcribed)} onClick={() => void process('save')}>{busy === 'save' ? 'Saving…' : 'Save internal draft'}</button>
      </>}
    </section>}
  </div>;
}
