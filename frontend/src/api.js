import { auth } from './firebase';

const API_BASE =
  process.env.REACT_APP_API_BASE_URL ||
  (window.location.hostname === 'localhost' ? 'http://127.0.0.1:8000' : '/api');

export async function authedFetch(url, options = {}) {
  const headers = new Headers(options.headers || {});
  const isForm = typeof FormData !== 'undefined' && options.body instanceof FormData;
  if (!isForm && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const user = auth.currentUser;
  if (user) {
    const token = await user.getIdToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
  }
  return fetch(url, { ...options, headers });
}

export async function fetchTimeline() {
  const res = await authedFetch(`${API_BASE}/timeline`);
  if (!res.ok) throw new Error('Failed to fetch timeline');
  return res.json();
}

export async function fetchBodyAreas() {
  const res = await authedFetch(`${API_BASE}/body-areas`);
  if (!res.ok) throw new Error('Failed to fetch body areas');
  return res.json();
}

export async function fetchDoctors() {
  const res = await authedFetch(`${API_BASE}/doctors`);
  if (!res.ok) throw new Error('Failed to fetch doctors');
  return res.json();
}

export async function fetchLocations() {
  const res = await authedFetch(`${API_BASE}/locations`);
  if (!res.ok) throw new Error('Failed to fetch locations');
  return res.json();
}

export async function fetchCategories() {
  const res = await authedFetch(`${API_BASE}/categories`);
  if (!res.ok) throw new Error('Failed to fetch categories');
  return res.json();
}

export async function fetchImaging() {
  const res = await authedFetch(`${API_BASE}/imaging`);
  if (!res.ok) throw new Error('Failed to fetch imaging');
  return res.json();
}

export function getImagingDownloadUrl(eventId) {
  return `${API_BASE}/imaging/${eventId}/download`;
}

export async function downloadImagingStudy(eventId) {
  const user = auth.currentUser;
  if (!user) throw new Error('Not signed in');
  const token = await user.getIdToken();
  const res = await fetch(`${API_BASE}/imaging/${encodeURIComponent(eventId)}/download`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error('Download failed');
  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename="(.+?)"/);
  const filename = match?.[1] || 'imaging';
  return { blob, filename };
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
  const res = await authedFetch(`${API_BASE}/event/${eventId}/query`, {
    method: 'POST',
    body: JSON.stringify({ question }),
  });
  if (!res.ok) throw new Error('Query failed');
  const data = await res.json();
  return data.answer;
}

export async function fetchConversation(conversationId) {
  const res = await authedFetch(`${API_BASE}/chat/conversation/${conversationId}`);
  if (!res.ok) return { messages: [] };
  const data = await res.json();
  return data;
}

export async function sendGlobalChat(question, conversationId = null, scope = {}) {
  const res = await authedFetch(`${API_BASE}/chat`, {
    method: 'POST',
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

export async function uploadDocument(file, comment = '', residentId = '') {
  const form = new FormData();
  form.append('file', file);
  form.append('comment', comment || '');
  if (residentId) form.append('resident_id', residentId);
  const res = await authedFetch(`${API_BASE}/documents/upload`, {
    method: 'POST',
    body: form,
  });
  if (!res.ok) throw new Error('Upload failed');
  return res.json();
}

export async function fetchDocuments() {
  const res = await authedFetch(`${API_BASE}/documents`);
  if (!res.ok) throw new Error('Failed to fetch documents');
  return res.json();
}

export async function fetchCaretakerResidents() {
  const res = await authedFetch(`${API_BASE}/caretaker/residents`);
  if (!res.ok) throw new Error('Failed to fetch linked residents');
  return res.json();
}

export async function fetchCaretakerTimeline(residentId) {
  const res = await authedFetch(`${API_BASE}/caretaker/residents/${residentId}/timeline`);
  if (!res.ok) throw new Error('Failed to fetch resident timeline');
  return res.json();
}

export async function fetchAuthMe() {
  const res = await authedFetch(`${API_BASE}/auth/me`);
  if (!res.ok) throw new Error('Failed to load profile');
  return res.json();
}

export async function fetchCaretakerMessages(residentId) {
  const res = await authedFetch(`${API_BASE}/caretaker/residents/${residentId}/messages`);
  if (!res.ok) throw new Error('Failed to load messages');
  return res.json();
}

export async function postCaretakerMessage(residentId, body) {
  const res = await authedFetch(`${API_BASE}/caretaker/residents/${residentId}/messages`, {
    method: 'POST',
    body: JSON.stringify({ body }),
  });
  if (!res.ok) throw new Error('Failed to send message');
  return res.json();
}

export async function fetchStaffMessageThreads() {
  const res = await authedFetch(`${API_BASE}/staff/messages`);
  if (!res.ok) throw new Error('Failed to load staff inbox');
  return res.json();
}

export async function postStaffMessageReply(threadId, body) {
  const res = await authedFetch(`${API_BASE}/staff/messages/${encodeURIComponent(threadId)}/reply`, {
    method: 'POST',
    body: JSON.stringify({ body }),
  });
  if (!res.ok) throw new Error('Failed to send reply');
  return res.json();
}

export async function fetchAlertPrefs(residentId) {
  const res = await authedFetch(`${API_BASE}/caretaker/residents/${residentId}/alert-prefs`);
  if (!res.ok) throw new Error('Failed to load alert preferences');
  return res.json();
}

export async function putAlertPrefs(residentId, payload) {
  const res = await authedFetch(`${API_BASE}/caretaker/residents/${residentId}/alert-prefs`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error('Failed to save alert preferences');
  return res.json();
}

export async function postResidentAiChat(residentId, question, conversationId = null) {
  const res = await authedFetch(`${API_BASE}/caretaker/residents/${residentId}/ai/chat`, {
    method: 'POST',
    body: JSON.stringify({ question, conversation_id: conversationId }),
  });
  if (!res.ok) throw new Error('Chat request failed');
  return res.json();
}

export async function fetchResidentAiChat(residentId) {
  const res = await authedFetch(`${API_BASE}/caretaker/residents/${residentId}/ai/chat`);
  if (!res.ok) throw new Error('Failed to load AI chat');
  return res.json();
}

export async function fetchAdminResidents() {
  const res = await authedFetch(`${API_BASE}/admin/residents`);
  if (!res.ok) throw new Error('Failed to load residents');
  return res.json();
}

export async function postAdminResident(payload) {
  const res = await authedFetch(`${API_BASE}/admin/residents`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error('Failed to create resident');
  return res.json();
}

export async function fetchAdminResident(residentId) {
  const res = await authedFetch(`${API_BASE}/admin/residents/${residentId}`);
  if (!res.ok) throw new Error('Failed to load resident');
  return res.json();
}

export async function fetchAdminResidentDocuments(residentId) {
  const res = await authedFetch(`${API_BASE}/admin/residents/${encodeURIComponent(residentId)}/documents`);
  if (!res.ok) throw new Error('Failed to load resident documents');
  return res.json();
}

export async function uploadAdminResidentDocument(residentId, file, comment = '') {
  const form = new FormData();
  form.append('file', file);
  form.append('comment', comment || '');
  const res = await authedFetch(`${API_BASE}/admin/residents/${encodeURIComponent(residentId)}/documents/upload`, {
    method: 'POST',
    body: form,
  });
  if (!res.ok) throw new Error('Upload failed');
  return res.json();
}

export async function fetchAdminResidentTimeline(residentId) {
  const res = await authedFetch(`${API_BASE}/admin/residents/${encodeURIComponent(residentId)}/timeline`);
  if (!res.ok) throw new Error('Failed to load resident timeline');
  return res.json();
}

export async function fetchAdminResidentAiChat(residentId) {
  const res = await authedFetch(`${API_BASE}/admin/residents/${encodeURIComponent(residentId)}/ai/chat`);
  if (!res.ok) throw new Error('Failed to load resident AI chat');
  return res.json();
}

export async function postAdminResidentAiChat(residentId, payload) {
  const res = await authedFetch(`${API_BASE}/admin/residents/${encodeURIComponent(residentId)}/ai/chat`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error('AI chat failed');
  return res.json();
}

export async function fetchStaffResidents() {
  const res = await authedFetch(`${API_BASE}/staff/residents`);
  if (!res.ok) throw new Error('Failed to load residents');
  return res.json();
}

export async function fetchStaffPendingAppointments() {
  const res = await authedFetch(`${API_BASE}/staff/appointments`);
  if (!res.ok) throw new Error('Failed to load appointments');
  return res.json();
}

export async function confirmStaffAppointment(appointmentId) {
  const res = await authedFetch(`${API_BASE}/staff/appointments/${appointmentId}/confirm`, {
    method: 'PUT',
  });
  if (!res.ok) throw new Error('Confirm failed');
  return res.json();
}

export async function postStaffDailyLog(residentId, summary, category = 'general') {
  const res = await authedFetch(`${API_BASE}/staff/residents/${residentId}/daily-log`, {
    method: 'POST',
    body: JSON.stringify({ summary, category }),
  });
  if (!res.ok) throw new Error('Daily log failed');
  return res.json();
}

export async function ensureFacilityBootstrap() {
  const res = await authedFetch(`${API_BASE}/admin/bootstrap`, { method: 'POST' });
  if (!res.ok) throw new Error('Bootstrap failed');
  return res.json();
}

export async function fetchCaretakerMedications(residentId) {
  const res = await authedFetch(`${API_BASE}/caretaker/residents/${residentId}/medications`);
  if (!res.ok) throw new Error('Failed to fetch medications');
  return res.json();
}

export async function fetchCaretakerProviders(residentId) {
  const res = await authedFetch(`${API_BASE}/caretaker/residents/${residentId}/providers`);
  if (!res.ok) throw new Error('Failed to fetch providers');
  return res.json();
}

export async function fetchCaretakerAppointments(residentId) {
  const res = await authedFetch(`${API_BASE}/caretaker/residents/${residentId}/appointments`);
  if (!res.ok) throw new Error('Failed to fetch appointments');
  return res.json();
}

export async function requestCaretakerAppointment(residentId, payload) {
  const res = await authedFetch(`${API_BASE}/caretaker/residents/${residentId}/appointments`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error('Appointment request failed');
  return res.json();
}

export async function fetchCaretakerInsurance(residentId) {
  const res = await authedFetch(`${API_BASE}/caretaker/residents/${residentId}/insurance`);
  if (!res.ok) throw new Error('Failed to fetch insurance');
  return res.json();
}

export async function putCaretakerInsurance(residentId, payload) {
  const res = await authedFetch(`${API_BASE}/caretaker/residents/${residentId}/insurance`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error('Insurance update failed');
  return res.json();
}

export async function downloadDocument(documentId) {
  const user = auth.currentUser;
  if (!user) throw new Error('Not signed in');
  const token = await user.getIdToken();
  const res = await fetch(`${API_BASE}/documents/${documentId}/download`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error('Download failed');
  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename="(.+?)"/);
  const filename = match?.[1] || 'document';
  return { blob, filename };
}

/** -------- Admin: residents & consent -------- */

export async function putAdminResident(residentId, payload) {
  const res = await authedFetch(`${API_BASE}/admin/residents/${residentId}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error('Update resident failed');
  return res.json();
}

export async function deleteAdminResident(residentId) {
  const res = await authedFetch(`${API_BASE}/admin/residents/${residentId}`, { method: 'DELETE' });
  if (!res.ok) throw new Error('Discharge failed');
  return res.json();
}

export async function postAdminResidentConsentInvite(residentId, inviteEmail) {
  const res = await authedFetch(`${API_BASE}/admin/residents/${residentId}/consent`, {
    method: 'POST',
    body: JSON.stringify({ invite_email: inviteEmail }),
  });
  if (!res.ok) throw new Error('Invite failed');
  return res.json();
}

export async function fetchAdminResidentConsents(residentId) {
  const res = await authedFetch(`${API_BASE}/admin/residents/${residentId}/consent`);
  if (!res.ok) throw new Error('Failed to load consents');
  return res.json();
}

export async function deleteAdminResidentConsent(residentId, consentId) {
  const res = await authedFetch(`${API_BASE}/admin/residents/${residentId}/consent/${consentId}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error('Revoke failed');
  return res.json();
}

export async function fetchAdminConsentPending() {
  const res = await authedFetch(`${API_BASE}/admin/consent/pending`);
  if (!res.ok) throw new Error('Failed to load pending consents');
  return res.json();
}

export async function postAdminConsentApprove(consentId) {
  const res = await authedFetch(`${API_BASE}/admin/consent/${consentId}/approve`, { method: 'POST' });
  if (!res.ok) throw new Error('Approve failed');
  return res.json();
}

export async function postAdminConsentReject(consentId, reason = '') {
  const res = await authedFetch(`${API_BASE}/admin/consent/${consentId}/reject`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
  if (!res.ok) throw new Error('Reject failed');
  return res.json();
}

/** -------- Admin: staff -------- */

export async function fetchAdminStaff() {
  const res = await authedFetch(`${API_BASE}/admin/staff`);
  if (!res.ok) throw new Error('Failed to load staff');
  return res.json();
}

export async function postAdminStaff(payload) {
  const res = await authedFetch(`${API_BASE}/admin/staff`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error('Add staff failed');
  return res.json();
}

export async function deleteAdminStaff(firebaseUid) {
  const res = await authedFetch(`${API_BASE}/admin/staff/${encodeURIComponent(firebaseUid)}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error('Remove staff failed');
  return res.json();
}

/** Remove a facility user (staff or admin) by FacilityUser row id — preferred for email-pending staff. */
export async function deleteAdminStaffRecord(staffRecordId) {
  const res = await authedFetch(`${API_BASE}/admin/staff/record/${encodeURIComponent(staffRecordId)}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error('Remove staff failed');
  return res.json();
}

export async function fetchAdminStaffAssignments() {
  const res = await authedFetch(`${API_BASE}/admin/staff-assignments`);
  if (!res.ok) throw new Error('Failed to load staff assignments');
  return res.json();
}

export async function putAdminStaffAssignments(byStaff) {
  const res = await authedFetch(`${API_BASE}/admin/staff-assignments`, {
    method: 'PUT',
    body: JSON.stringify({ by_staff: byStaff }),
  });
  if (!res.ok) throw new Error('Save assignments failed');
  return res.json();
}

/** -------- Caretaker: resident documents -------- */

export async function fetchCaretakerDocuments(residentId) {
  const res = await authedFetch(`${API_BASE}/caretaker/residents/${encodeURIComponent(residentId)}/documents`);
  if (!res.ok) throw new Error('Failed to load documents');
  return res.json();
}

export async function uploadCaretakerDocument(residentId, file, comment = '') {
  const form = new FormData();
  form.append('file', file);
  form.append('comment', comment || '');
  const res = await authedFetch(
    `${API_BASE}/caretaker/residents/${encodeURIComponent(residentId)}/documents/upload`,
    {
      method: 'POST',
      body: form,
    }
  );
  if (!res.ok) throw new Error('Upload failed');
  return res.json();
}

/** -------- Personal PHR (legacy owner_uid) -------- */

export async function fetchPersonalInsurance() {
  const res = await authedFetch(`${API_BASE}/insurance`);
  if (!res.ok) throw new Error('Failed to load insurance');
  return res.json();
}

export async function postPersonalInsurance(payload) {
  const res = await authedFetch(`${API_BASE}/insurance`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error('Insurance save failed');
  return res.json();
}

/** -------- Shared utilities -------- */

export async function postProvidersSeed() {
  const res = await authedFetch(`${API_BASE}/providers/seed`, { method: 'POST' });
  if (!res.ok) throw new Error('Seed failed');
  return res.json();
}

export async function postAppointmentsRecommend(payload) {
  const res = await authedFetch(`${API_BASE}/appointments/recommend`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error('Recommend failed');
  return res.json();
}

export async function postAppointmentsSchedule(payload) {
  const res = await authedFetch(`${API_BASE}/appointments/schedule`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error('Schedule failed');
  return res.json();
}
