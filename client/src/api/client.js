const BASE = '/api';

function localTz() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Tashkent'; } catch (_) { return 'Asia/Tashkent'; }
}

async function request(path, options = {}) {
  const res = await fetch(BASE + path, {
    credentials: 'include',
    headers: options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' },
    ...options
  });
  if (!res.ok) {
    let msg = 'Request failed';
    try { msg = (await res.json()).error || msg; } catch (_) {}
    throw new Error(msg);
  }
  if (res.status === 204) return null;
  return res.json();
}

export const api = {
  // auth
  login: (username, password) => request('/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) }),
  register: (name, username, password, email) => request('/auth/register', { method: 'POST', body: JSON.stringify({ name, username, password, email }) }),
  verifyEmail: (token) => request(`/auth/verify?token=${encodeURIComponent(token)}`),
  resendVerification: (username) => request('/auth/resend-verification', { method: 'POST', body: JSON.stringify({ username }) }),
  logout: () => request('/auth/logout', { method: 'POST' }),
  me: () => request('/auth/me'),
  listStudents: () => request('/auth/students'),
  createStudent: (data) => request('/auth/students', { method: 'POST', body: JSON.stringify(data) }),
  resetStudentPassword: (id, password) => request(`/auth/students/${id}/password`, { method: 'PUT', body: JSON.stringify({ password }) }),
  listAssistants: () => request('/auth/assistants'),
  createAssistant: (data) => request('/auth/assistants', { method: 'POST', body: JSON.stringify(data) }),
  resetAssistantPassword: (id, password) => request(`/auth/assistants/${id}/password`, { method: 'PUT', body: JSON.stringify({ password }) }),
  deleteAssistant: (id) => request(`/auth/assistants/${id}`, { method: 'DELETE' }),
  deleteStudent: (id) => request(`/auth/students/${id}`, { method: 'DELETE' }),

  // tests
  listTests: (type) => request('/tests' + (type ? `?type=${type}` : '')),
  testsWithProgress: (type) => request('/tests/with-progress' + (type ? `?type=${type}` : '')),
  testMeta: (id) => request(`/tests/${id}/meta`),
  uploadTest: (formData) => request('/tests', { method: 'POST', body: formData }),
  replaceTestFile: (id, formData) => request(`/tests/${id}/file`, { method: 'PATCH', body: formData }),
  createWritingTest: (formData) => request('/tests/writing', { method: 'POST', body: formData }),
  deleteTest: (id) => request(`/tests/${id}`, { method: 'DELETE' }),
  setTestMock: (id, mockId) => request(`/tests/${id}/mock`, { method: 'PATCH', body: JSON.stringify({ mock_id: mockId }) }),
  setTestPart: (id, partScope, partNumber) => request(`/tests/${id}/part`, { method: 'PATCH', body: JSON.stringify({ part_scope: partScope, part_number: partNumber }) }),
  listMocks: () => request('/tests/mocks'),
  createMock: (title) => request('/tests/mocks', { method: 'POST', body: JSON.stringify({ title }) }),
  deleteMock: (id) => request(`/tests/mocks/${id}`, { method: 'DELETE' }),

  // attempts
  submitAttempt: (data) => request('/attempts', { method: 'POST', body: JSON.stringify(data) }),
  myAttempts: (type) => request('/attempts/mine' + (type ? `?type=${type}` : '')),
  weakAreas: (type) => request(`/attempts/weak-areas?type=${type}`),
  backfillQtypes: () => request('/attempts/backfill-qtypes', { method: 'POST' }),
  latestResults: () => request('/attempts/latest'),
  progress: () => request('/attempts/progress'),
  getAttempt: (id) => request(`/attempts/${id}`),
  allResults: () => request('/attempts'),
  pendingQueue: () => request('/attempts/queue/pending'),
  gradeAttempt: (id, band_final, feedback) => request(`/attempts/${id}/grade`, { method: 'PUT', body: JSON.stringify({ band_final, feedback }) }),
  bulkDeleteAttempts: (ids) => request('/attempts/bulk-delete', { method: 'POST', body: JSON.stringify({ ids }) }),
  resetAttempt: (id) => request(`/attempts/${id}`, { method: 'DELETE' }),
  postSpeakingScore: (student_id, band_final, mock_id) => request('/attempts/speaking', { method: 'POST', body: JSON.stringify({ student_id, band_final, mock_id }) }),

  // result sheets (shareable per-day results table: CDI + paper)
  listSheets: () => request('/sheets'),
  createSheet: (data) => request('/sheets', { method: 'POST', body: JSON.stringify(data) }),
  updateSheet: (id, data) => request(`/sheets/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteSheet: (id) => request(`/sheets/${id}`, { method: 'DELETE' }),
  getSheet: (id) => request(`/sheets/${id}`),
  addPaperRows: (id, rows) => request(`/sheets/${id}/paper`, { method: 'POST', body: JSON.stringify({ rows }) }),
  updatePaperRow: (rid, data) => request(`/sheets/paper/${rid}`, { method: 'PUT', body: JSON.stringify(data) }),
  deletePaperRow: (rid) => request(`/sheets/paper/${rid}`, { method: 'DELETE' }),
  publicSheet: (token) => request(`/sheets/public/${encodeURIComponent(token)}`),
  mySheetCode: (token) => request(`/sheets/public/${encodeURIComponent(token)}/mine`),
  setSheetOverride: (id, data) => request(`/sheets/${id}/override`, { method: 'PUT', body: JSON.stringify(data) }),
  setSheetCdiHidden: (id, userId, hidden) => request(`/sheets/${id}/override/${userId}/hidden`, { method: 'PUT', body: JSON.stringify({ hidden }) }),
  deleteSheetOverride: (id, userId) => request(`/sheets/${id}/override/${userId}`, { method: 'DELETE' }),

  // leaderboard
  leaderboard: () => request('/attempts/leaderboard'),

  // lessons (speaking/writing samples)
  listLessons: (params = {}) => {
    const { skill, kind } = typeof params === 'string' ? { skill: params } : params;
    const qs = new URLSearchParams();
    if (skill) qs.set('skill', skill);
    if (kind) qs.set('kind', kind);
    const q = qs.toString();
    return request('/lessons' + (q ? `?${q}` : ''));
  },
  getLesson: (id) => request(`/lessons/${id}`),
  createLesson: (formData) => request('/lessons', { method: 'POST', body: formData }),
  updateLesson: (id, formData) => request(`/lessons/${id}`, { method: 'PUT', body: formData }),
  deleteLesson: (id) => request(`/lessons/${id}`, { method: 'DELETE' }),

  // vocabulary trainer
  listVocabCategories: () => request('/vocab/categories'),
  createVocabCategory: (name, description) => request('/vocab/categories', { method: 'POST', body: JSON.stringify({ name, description }) }),
  updateVocabCategory: (id, name, description) => request(`/vocab/categories/${id}`, { method: 'PUT', body: JSON.stringify({ name, description }) }),
  deleteVocabCategory: (id) => request(`/vocab/categories/${id}`, { method: 'DELETE' }),
  listVocabSets: (categoryId) => request(`/vocab/categories/${categoryId}/sets`),
  getVocabSet: (id) => request(`/vocab/sets/${id}`),
  createVocabSet: (category_id, name) => request('/vocab/sets', { method: 'POST', body: JSON.stringify({ category_id, name }) }),
  updateVocabSet: (id, data) => request(`/vocab/sets/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteVocabSet: (id) => request(`/vocab/sets/${id}`, { method: 'DELETE' }),
  addVocabWord: (setId, english, russian, uzbek) => request(`/vocab/sets/${setId}/words`, { method: 'POST', body: JSON.stringify({ english, russian, uzbek }) }),
  bulkAddVocabWords: (setId, text) => request(`/vocab/sets/${setId}/words/bulk`, { method: 'POST', body: JSON.stringify({ text }) }),
  updateVocabWord: (id, english, russian, uzbek) => request(`/vocab/words/${id}`, { method: 'PUT', body: JSON.stringify({ english, russian, uzbek }) }),
  deleteVocabWord: (id) => request(`/vocab/words/${id}`, { method: 'DELETE' }),

  // messages
  inbox: () => request('/messages/inbox'),
  unreadCount: () => request('/messages/unread-count'),
  markRead: (id) => request(`/messages/${id}/read`, { method: 'PUT' }),
  sendMessage: (to_user_id, body) => request('/messages', { method: 'POST', body: JSON.stringify({ to_user_id, body }) }),

  // motivation
  latestMotivation: () => request('/motivation/latest'),
  postMotivation: (message) => request('/motivation', { method: 'POST', body: JSON.stringify({ message }) }),

  // blog (mini-blog, admin-authored)
  listBlogPosts: (limit) => request('/blog' + (limit ? `?limit=${limit}` : '')),
  getBlogPost: (id) => request(`/blog/${id}`),
  createBlogPost: (title, body) => request('/blog', { method: 'POST', body: JSON.stringify({ title, body }) }),
  updateBlogPost: (id, title, body) => request(`/blog/${id}`, { method: 'PUT', body: JSON.stringify({ title, body }) }),
  deleteBlogPost: (id) => request(`/blog/${id}`, { method: 'DELETE' }),

  // listening dictation
  listDictations: () => request('/dictations'),
  getDictation: (id) => request(`/dictations/${id}`),
  checkDictation: (id, answers) => request(`/dictations/${id}/check`, { method: 'POST', body: JSON.stringify({ answers }) }),
  adminDictations: () => request('/dictations/admin/all'),
  createDictation: (data) => request('/dictations', { method: 'POST', body: JSON.stringify(data) }),
  updateDictation: (id, data) => request(`/dictations/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteDictation: (id) => request(`/dictations/${id}`, { method: 'DELETE' }),

  // writing correction studio
  writingQueue: (filter) => request(`/writing/reviews?filter=${filter || 'todo'}`),
  writingReview: (attemptId) => request(`/writing/reviews/${attemptId}`),
  saveWritingReview: (attemptId, data) => request(`/writing/reviews/${attemptId}`, { method: 'PUT', body: JSON.stringify(data) }),
  publishWritingReview: (attemptId) => request(`/writing/reviews/${attemptId}/publish`, { method: 'POST' }),
  unpublishWritingReview: (attemptId) => request(`/writing/reviews/${attemptId}/unpublish`, { method: 'POST' }),
  uploadWritingAudio: (attemptId, formData) => request(`/writing/reviews/${attemptId}/audio`, { method: 'POST', body: formData }),
  deleteWritingAudio: (attemptId) => request(`/writing/reviews/${attemptId}/audio`, { method: 'DELETE' }),
  myWriting: () => request('/writing/mine'),
  myWritingReview: (attemptId) => request(`/writing/mine/${attemptId}`),

  // speaking
  requestSpeaking: (preferred_at, note) => request('/speaking/requests', { method: 'POST', body: JSON.stringify({ preferred_at, note }) }),
  mySpeakingRequests: () => request('/speaking/requests/mine'),
  cancelSpeakingRequest: (id) => request(`/speaking/requests/${id}/cancel`, { method: 'PUT' }),
  speakingRequests: (status) => request(`/speaking/requests?status=${status || 'open'}`),
  actOnSpeakingRequest: (id, data) => request(`/speaking/requests/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  speakingFeedback: (studentId) => request('/speaking/feedback' + (studentId ? `?student_id=${studentId}` : '')),
  mySpeakingFeedback: () => request('/speaking/feedback/mine'),
  createSpeakingFeedback: (formData) => request('/speaking/feedback', { method: 'POST', body: formData }),
  updateSpeakingFeedback: (id, formData) => request(`/speaking/feedback/${id}`, { method: 'PUT', body: formData }),
  deleteSpeakingFeedback: (id) => request(`/speaking/feedback/${id}`, { method: 'DELETE' }),

  // study timer
  logStudySession: (data) => request('/study/sessions', { method: 'POST', body: JSON.stringify(data) }),
  deleteStudySession: (id) => request(`/study/sessions/${id}`, { method: 'DELETE' }),
  studySummary: () => request(`/study/summary?tz=${encodeURIComponent(localTz())}`),
  studyOverview: () => request(`/study/admin/overview?tz=${encodeURIComponent(localTz())}`),
  studentStudy: (id) => request(`/study/admin/student/${id}?tz=${encodeURIComponent(localTz())}`)
};
