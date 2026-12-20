# MedNote AI

**A shared longitudinal care note that helps clinicians understand what matters now in under 10 seconds - without hiding where AI-derived information came from.**

- **Original Nightingale release:** [Live demo](https://nightingale-care-note.vercel.app) · [Demo video](https://youtu.be/pesI9CGg5-k) · [Technical brief](docs/TECHNICAL_BRIEF.md)

MedNote AI is the North American English edition. The demo uses fictional names, initial-based avatars, and North American contact formats. All cases and records are synthetic.

## Why MedNote AI

MedNote AI surfaces three current priorities from a fragmented record. Clinicians can see the source for each item and review or dismiss ordinary suggestions.

## 10-second Glance

Emily Carter's clinician view surfaces exactly three priorities: dizziness after a medication change, worsening HbA1c, and a pending renal-function follow-up. Deterministic components cover risk, unresolved action, recency, clinical change, conflict, and confirmation. A bounded clinic multiplier may reorder ordinary workflow attention, but a deterministic safety floor remains first and cannot be dismissed.

**Learning adapts workflow ordering, never clinical truth or deterministic safety risk.**

## Provenance and trust

Every surfaced highlight cites an immutable care-entry version, exact character span, stored excerpt, and SHA-256 source hash. The server verifies the source, version, bounds, excerpt, and hash before returning the claim. **No valid provenance means no normal surfaced AI claim.** “View evidence” scrolls to the source entry and temporarily marks the exact phrase.

The UI intentionally avoids decorative confidence percentages. It exposes observable workflow states instead: AI Suggested, Clinician Confirmed, Clinician Rejected, Conflict Detected, Needs Review, and Superseded.

## Safety architecture

The real runtime path is:

```text
Authenticate and authorize
→ contextual PHI redaction
→ deterministic provider
→ schema validation
→ critical-token grounding
→ typed conflict detection
→ deterministic risk floor
→ abstain or Needs Review
→ internal draft + provenance + metadata-only audit
```

Critical-token grounding checks medication identity, numbers, dose, units, frequency, laboratory values, polarity, allergy, reaction, and medication status. Unsupported or mismatched assertions are withheld instead of becoming normal clinical facts. Conflict detection is deliberately narrow: allergy polarity, medication status, and dosage across AI-human or human-human assertions.

## Patient experience

Patient View is a separate, plain-language experience centered on identity, what to know, what to do next, current and recent care, and the care team. It does not expose internal comments, raw AI notes, provenance, ranking mechanics, revisions, or internal trust states. Patient-visible records cross a separate release boundary enforced in both application logic and PostgreSQL RLS.

The family-profile flow is a clearly labelled synthetic consent prototype. It is not delegated hospital-account federation.

## Consultation recording

In the clinician workspace, open **Record consult** to start, pause, resume, or stop a microphone recording. Use HTTPS or localhost and grant microphone permission. Recordings are limited to two minutes and 4 MB. You can play back or discard the clip locally.

The send icon transcribes the recording with `gpt-transcribe` and appends it to **Consultation notes**. You can also type or paste notes directly. **Generate visit draft** uses `gpt-6.1-terra` by default. The prompt separates patient-reported history, observations, and agreed follow-up, while preserving doses, dates, denials, and uncertainty. Selected identifiers are redacted before draft generation. Audio is sent as recorded.

Review and edit the generated draft, check it against the source, and select **Save internal draft**. This saves the redacted source, reviewed text, and audit metadata to the current patient's internal timeline. It creates no priority highlights or patient-visible release.

Add or remove your OpenAI API key under the **Settings** gear in the main header. The key is saved in the current browser and sent through the app's server for each OpenAI request. Clinical use requires an access-controlled deployment and organizational review of recording consent, patient data handling, and vendor agreements. Patient View continues to show a synthetic capture walkthrough.

## Architecture

```text
Browser → Next.js 16 / TypeScript on Vercel
        → authenticated server routes
        → Supabase Auth + PostgreSQL + Row-Level Security

Stored safe highlights → provenance verification → importance engine → Glance
```

The active relational model covers clinics, profiles, patients, care entries, immutable versions, comments, tasks, highlights, provenance spans, AI-scribed metadata, feedback, clinic weights, redaction events, and audit logs. Section-level expected-version checks return deterministic `409 Conflict`; reverts and clinical Undo create compensating versions instead of deleting history.

## Runtime AI pipeline

`POST /api/scribe` authenticates the caller, permits only an authorized clinician in the patient clinic, redacts before provider processing, validates and grounds assertions, detects supported conflicts, applies the safety floor, abstains when necessary, and persists only an internal or review-required draft with provenance and audit metadata.

`/api/scribe` uses the `deterministic-clinical-v2` provider. The optional recording path uses a separate endpoint, `/api/voice`, and its generated drafts require manual review.

## Security and RLS

The role selector signs into allowlisted synthetic Supabase Auth accounts; browser-selected role text is never authorization authority. PostgreSQL policies enforce clinic scope, patient ownership, release state, role permissions, author ownership, and denial of internal resources. Staff cannot overwrite clinician notes, clinicians cannot overwrite staff notes, patients cannot read another patient or internal AI/comments/revisions, and Clinic A cannot read Clinic B.

PHI redaction covers contextual known names (including titled and CJK names), ID, phone, email, address/multiline address, and DOB while preserving medication, dose, frequency, laboratory values, and non-identifying clinical dates. In a production redactor, false negatives are privacy failures and false positives are clinical-accuracy failures; both require evaluation.

## Performance

The production benchmark signs in through `/api/session`, reuses the authenticated cookie, performs 15 warmups, then measures 100 `/api/highlights` requests; any non-200 fails the run. Production measurement on 28 Aug 2026:

```text
P50 207.60 ms · P95 268.50 ms · P99 322.75 ms · failures 0
```

The required warm-path target is P95 ≤ 300 ms.

## Testing

```bash
npm run lint
npm run typecheck
npm run test:safety
NIGHTINGALE_BASE_URL=http://localhost:3000 npm run test:micro
npx next build --webpack
NIGHTINGALE_BASE_URL=http://localhost:3000 npm run benchmark:glance
```

The benchmark and live validation figures above are from the original Nightingale release. Run the integration tests against a dedicated MedNote demo database.

## Demo accounts and role switching

Use **Viewing as** to switch among Dr. Ethan Morgan (Clinician), Nurse Olivia Reed (Staff), Emily Carter (Patient), and Clinic Admin. Each switch performs a server-side Supabase Auth session exchange.

## Local development

Requirements: Node 22.13+, Python 3.11+, and a fresh Supabase demo project. Run migrations and seed the MedNote cases on that project. Existing Nightingale entry versions are immutable and will retain their original text if reused.

```bash
npm ci
cp .env.example .env.local
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase db push
npm run db:seed
npm run dev
```

Create the Python environment once:

```bash
python3 -m venv .venv
.venv/bin/pip install pytest
```

`.env.example` contains placeholders only. Never commit `.env.local`, the Supabase secret key, or the server-only demo password.

## Known limitations

- The deterministic scribe pipeline supports a limited set of extraction and conflict checks.
- Clinical recording supports short, manually initiated microphone clips. It transcribes after recording and does not assign speaker labels. The patient capture walkthrough uses sample text.
- No EHR/FHIR integration or real patient data.
- Family connection is a session-only consent/federation prototype.
- Entry-level comments work; Reply creates a mention-prefilled follow-up rather than a nested parent/child thread.
- Task status persists and can be undone; the API supports owner changes, but the current UI does not expose task reassignment.
- No seeded AI nurse-consult summary; the shared care-entry model supports AI entries, and the demo includes AI doctor and AI patient-session entries.
- At 390 px the collaboration drawer has an 18 px transformed edge beyond the viewport; the document itself does not horizontally scroll.

## Attribution

See [ATTRIBUTION.txt](ATTRIBUTION.txt). OpenAI Codex was used as an AI-assisted development tool.
