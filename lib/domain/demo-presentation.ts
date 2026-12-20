// The existing deployment keeps its original immutable demo records.
// Match both the fixture UUID and original name before applying display aliases.
const aliases = [
  ['20000000-0000-4000-8000-000000000001', 'Sarah Tan', 'Emily Carter', 'EC-2048'],
  ['20000000-0000-4000-8000-000000000002', 'Jason Lee', 'Jordan Brooks', 'JB-1842'],
  ['20000000-0000-4000-8000-000000000003', 'Mei Nordin', 'Isabel Rivera', 'IR-2310'],
  ['20000000-0000-4000-8000-000000000004', 'Daniel Koh', 'Noah Bennett', 'NB-0974'],
  ['20000000-0000-4000-8000-000000000005', 'Farah Aziz', 'Amina Johnson', 'AJ-3401'],
] as const;

export function presentDemoPatient<T extends { id: string; full_name: string; external_id: string }>(patient: T): T {
  const fixture = aliases.find(([id, originalName]) => id === patient.id && originalName === patient.full_name);
  return fixture ? { ...patient, full_name: fixture[2], external_id: fixture[3] } : patient;
}
