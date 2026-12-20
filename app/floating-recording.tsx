'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import ClinicalRecording, { type RecordingActivity } from './clinical-recording';
import { MicrophoneIcon } from './reviewed-consultation';

type Position = { x: number; y: number };

export default function FloatingRecording({ patientId, onSaved }: { patientId: string; onSaved: () => void }) {
  const [opened, setOpened] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [activity, setActivity] = useState<RecordingActivity>('idle');
  const [position, setPosition] = useState<Position | null>(null);
  const card = useRef<HTMLElement>(null);
  const handle = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);

  function move(x: number, y: number) {
    if (!card.current) return;
    const { width, height } = card.current.getBoundingClientRect();
    setPosition({
      x: Math.max(8, Math.min(x, window.innerWidth - width - 8)),
      y: Math.max(8, Math.min(y, window.innerHeight - height - 8)),
    });
  }

  useEffect(() => {
    if (!expanded) return;
    handle.current?.focus({ preventScroll: true });
    function keepVisible() {
      const rect = card.current?.getBoundingClientRect();
      if (rect) move(rect.left, rect.top);
    }
    keepVisible();
    window.addEventListener('resize', keepVisible);
    return () => window.removeEventListener('resize', keepVisible);
  }, [expanded]);

  function collapse() {
    setExpanded(false);
    trigger.current?.focus({ preventScroll: true });
  }

  const compact = opened && !expanded && activity !== 'idle';
  const status = activity === 'recording' ? 'Recording' : activity === 'paused' ? 'Paused' : 'Recording ready';
  return <>
    <button ref={trigger} type="button" className="quiet-button consult-record-button" data-activity={compact ? activity : undefined}
      aria-expanded={expanded} aria-controls={opened ? 'floating-consultation' : undefined}
      aria-label={compact ? `${status}. Open consultation` : 'Record consultation'}
      onClick={() => {
        if (expanded) collapse();
        else { setOpened(true); setExpanded(true); }
      }}>
      {compact && activity === 'recording' ? <span className="floating-record-dot" aria-hidden="true" /> : <MicrophoneIcon />}
      {compact ? status : 'Record consultation'}
    </button>
    {opened && createPortal(
      <section ref={card} id="floating-consultation" className="floating-consultation" role="dialog" aria-labelledby="floating-consultation-title"
        hidden={!expanded} style={position ? { left: position.x, top: position.y, right: 'auto' } : undefined}
        onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); collapse(); } }}>
        <header className="floating-consultation-header">
          <button type="button" ref={handle} className="floating-consultation-handle" aria-labelledby="floating-consultation-title"
            title="Drag to move, or use the arrow keys"
            onPointerDown={(event) => {
              if (event.button !== 0 || !event.isPrimary) return;
              const rect = card.current?.getBoundingClientRect();
              if (!rect) return;
              drag.current = { id: event.pointerId, x: event.clientX - rect.left, y: event.clientY - rect.top };
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              const origin = drag.current;
              if (origin?.id === event.pointerId) move(event.clientX - origin.x, event.clientY - origin.y);
            }}
            onLostPointerCapture={() => { drag.current = null; }}
            onKeyDown={(event) => {
              const offsets: Record<string, Position> = { ArrowLeft: { x: -16, y: 0 }, ArrowRight: { x: 16, y: 0 }, ArrowUp: { x: 0, y: -16 }, ArrowDown: { x: 0, y: 16 } };
              const offset = offsets[event.key];
              const rect = card.current?.getBoundingClientRect();
              if (!offset || !rect) return;
              event.preventDefault();
              move(rect.left + offset.x, rect.top + offset.y);
            }}>
            <svg viewBox="0 0 16 20" width="14" height="18" fill="currentColor" aria-hidden="true">
              {[4, 10, 16].map((y) => <path key={y} d={`M5 ${y}a1.2 1.2 0 1 0 0 .01M11 ${y}a1.2 1.2 0 1 0 0 .01`} />)}
            </svg>
            <span id="floating-consultation-title">Record consultation</span>
          </button>
          <button type="button" className="quiet-button floating-consultation-fold" aria-label="Minimize recording" title="Minimize" onClick={collapse}>−</button>
        </header>
        <div className="floating-consultation-body">
          <ClinicalRecording patientId={patientId} role="clinician" onSaved={onSaved} onActivityChange={setActivity} />
        </div>
      </section>,
      document.body,
    )}
  </>;
}
