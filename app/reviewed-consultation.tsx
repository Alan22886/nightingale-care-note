const sectionNames = [
  'Patient-reported history',
  'Observations and results',
  'Agreed plan and follow-up',
  'Details to verify',
];

function sectionize(content: string) {
  const sections: Array<{ title?: string; lines: string[] }> = [];
  let section: (typeof sections)[number] = { lines: [] };
  for (const line of content.split(/\r?\n/)) {
    const heading = line.trim().replace(/^#{1,6}\s+/, '').replace(/\*\*/g, '').replace(/:\s*$/, '');
    const title = sectionNames.find((name) => name.toLowerCase() === heading.toLowerCase());
    if (title) {
      if (section.title || section.lines.some((text) => text.trim())) sections.push(section);
      section = { title, lines: [] };
    } else {
      section.lines.push(line);
    }
  }
  if (section.title || section.lines.some((line) => line.trim())) sections.push(section);
  return sections;
}

export function MicrophoneIcon() {
  return <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
    <rect x="9" y="3" width="6" height="12" rx="3" />
    <path d="M6 11v1a6 6 0 0 0 12 0v-1M12 18v3m-3 0h6" />
  </svg>;
}

export function ReviewedConsultation({ content, source }: { content: string; source: string }) {
  return <div className="reviewed-timeline-note">
    <div className="consult-note-sections">
      {sectionize(content).map(({ title, lines }, index) => (
        <section className="consult-note-section" key={index}>
          {title && <h4>{title}</h4>}
          {lines.join('\n').trim().split(/\n\s*\n/).filter(Boolean).map((paragraph, paragraphIndex) => <p key={paragraphIndex}>{paragraph}</p>)}
        </section>
      ))}
    </div>
    <details className="consult-source">
      <summary><span className="consult-source-chevron" aria-hidden="true">›</span>Consultation source</summary>
      <p>{source}</p>
    </details>
  </div>;
}
