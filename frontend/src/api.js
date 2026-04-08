const API_BASE =
  process.env.REACT_APP_API_BASE_URL ||
  (window.location.hostname === 'localhost' ? 'http://127.0.0.1:8000' : '/api');

export async function fetchTimeline() {
  const res = await fetch(`${API_BASE}/timeline`);
  if (!res.ok) throw new Error('Failed to fetch timeline');
  return res.json();
}

export async function fetchBodyAreas() {
  const res = await fetch(`${API_BASE}/body-areas`);
  if (!res.ok) throw new Error('Failed to fetch body areas');
  return res.json();
}

export async function fetchDoctors() {
  const res = await fetch(`${API_BASE}/doctors`);
  if (!res.ok) throw new Error('Failed to fetch doctors');
  return res.json();
}

export async function fetchLocations() {
  const res = await fetch(`${API_BASE}/locations`);
  if (!res.ok) throw new Error('Failed to fetch locations');
  return res.json();
}

export async function fetchCategories() {
  const res = await fetch(`${API_BASE}/categories`);
  if (!res.ok) throw new Error('Failed to fetch categories');
  return res.json();
}

export async function fetchImaging() {
  const res = await fetch(`${API_BASE}/imaging`);
  if (!res.ok) throw new Error('Failed to fetch imaging');
  return res.json();
}

export async function fetchClinicSummary(clinicName = 'My Clinic') {
  const res = await fetch(`${API_BASE}/clinic/summary?clinic_name=${encodeURIComponent(clinicName)}`);
  if (!res.ok) throw new Error('Failed to fetch clinic summary');
  return res.json();
}

export async function fetchClinicDiscoverableRecords(clinicName = 'My Clinic') {
  const res = await fetch(`${API_BASE}/clinic/discoverable-records?clinic_name=${encodeURIComponent(clinicName)}`);
  if (!res.ok) throw new Error('Failed to fetch discoverable records');
  return res.json();
}

export async function fetchClinicAccessRequests(clinicName = 'My Clinic') {
  const res = await fetch(`${API_BASE}/clinic/access-requests?clinic_name=${encodeURIComponent(clinicName)}`);
  if (!res.ok) throw new Error('Failed to fetch clinic access requests');
  return res.json();
}

export async function createClinicAccessRequest(payload) {
  const res = await fetch(`${API_BASE}/clinic/access-requests`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error('Failed to create access request');
  return res.json();
}

export async function fetchPatientAccessRequests() {
  const res = await fetch(`${API_BASE}/patient/access-requests`);
  if (!res.ok) throw new Error('Failed to fetch patient access requests');
  return res.json();
}

export async function decidePatientAccessRequest(requestId, decision) {
  const res = await fetch(`${API_BASE}/patient/access-requests/${requestId}/decision`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ decision }),
  });
  if (!res.ok) throw new Error('Failed to update access request');
  return res.json();
}

export async function fetchClinicApprovedRecords(clinicName = 'My Clinic') {
  const res = await fetch(`${API_BASE}/clinic/approved-records?clinic_name=${encodeURIComponent(clinicName)}`);
  if (!res.ok) throw new Error('Failed to fetch approved records');
  return res.json();
}

export function getClinicRecordDownloadUrl(eventId, clinicName = 'My Clinic') {
  return `${API_BASE}/clinic/records/${eventId}/download?clinic_name=${encodeURIComponent(clinicName)}`;
}

export async function sendClinicRecordQuery(eventId, clinicName, question) {
  const res = await fetch(`${API_BASE}/clinic/records/${eventId}/query`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clinic_name: clinicName, question }),
  });
  if (!res.ok) throw new Error('Clinic query failed');
  const data = await res.json();
  return data.answer;
}

export function getImagingDownloadUrl(eventId) {
  return `${API_BASE}/imaging/${eventId}/download`;
}

export function getAnatomyImageUrl() {
  return `${API_BASE}/anatomy/image`;
}

export async function anatomyPick(x, y) {
  const res = await fetch(`${API_BASE}/anatomy/pick`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ x: Math.round(x), y: Math.round(y) }),
  });
  if (!res.ok) throw new Error('Anatomy pick failed');
  return res.json();
}

export async function sendEventQuery(eventId, question) {
  const res = await fetch(`${API_BASE}/event/${eventId}/query`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question }),
  });
  if (!res.ok) throw new Error('Query failed');
  const data = await res.json();
  return data.answer;
}

export async function fetchConversation(conversationId) {
  const res = await fetch(`${API_BASE}/chat/conversation/${conversationId}`);
  if (!res.ok) return { messages: [] };
  const data = await res.json();
  return data;
}

export async function sendGlobalChat(question, conversationId = null, scope = {}) {
  const res = await fetch(`${API_BASE}/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      question,
      conversation_id: conversationId,
      workspace_id: scope.workspaceId || 'personal',
      patient_id: scope.patientId || 'self',
      viewer_role: scope.viewerRole || 'patient',
    }),
  });
  if (!res.ok) throw new Error('Chat failed');
  const data = await res.json();
  return { answer: data.answer, conversationId: data.conversation_id };
}
