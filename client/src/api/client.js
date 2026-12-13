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
    let msg = 'Request failed', body = null;
    try { body = await res.json(); msg = body.error || msg; } catch (_) {}
    const err = new Error(msg);
    err.status = res.status;
    err.code = body?.code;
    err.area = body?.area;
    // Free trial: anything a guest can't do opens the sign-up prompt, wherever it happens.
    if (['trial_limit', 'signup_required', 'preview_locked'].includes(err.code)) {
      try { window.dispatchEvent(new CustomEvent('trial-block', { detail: { code: err.code, area: err.area, message: msg } })); } catch (_) { /* old browser */ }
    }
    throw err;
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
  startGuest: () => request('/auth/guest', { method: 'POST' }),
  trialStatus: () => request('/trial'),
  adminTrial: () => request('/trial/admin'),
  adminSaveTrial: (data) => request('/trial/admin', { method: 'PUT', body: JSON.stringify(data) }),
  myAccount: () => request('/auth/me/account'),
  changeName: (name) => request('/auth/me/name', { method: 'PUT', body: JSON.stringify({ name }) }),
  changePassword: (current_password, new_password) => request('/auth/me/password', { method: 'PUT', body: JSON.stringify({ current_password, new_password }) }),
  listStudents: () => request('/auth/students'),
  newStudentsCount: () => request('/auth/students/new-count'),
  markStudentsSeen: () => request('/auth/students/seen', { method: 'POST' }),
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
  myMockAccess: () => request('/mock-access/mine'),
  requestMockAccess: (mockId, note) => request(`/mock-access/${mockId}/request`, { method: 'POST', body: JSON.stringify({ note }) }),
  cancelMockAccess: (mockId) => request(`/mock-access/${mockId}/request`, { method: 'DELETE' }),
  mockAccessCount: () => request('/mock-access/count'),
  mockAccessRequests: (status) => request(`/mock-access/requests?status=${status}`),
  approveMockAccess: (mockId, userId, reply) => request(`/mock-access/${mockId}/${userId}/approve`, { method: 'POST', body: JSON.stringify({ reply }) }),
  denyMockAccess: (mockId, userId, reply) => request(`/mock-access/${mockId}/${userId}/deny`, { method: 'POST', body: JSON.stringify({ reply }) }),
  revokeMockAccess: (mockId, userId) => request(`/mock-access/${mockId}/${userId}`, { method: 'DELETE' }),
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
  // vocabulary book ("Vocabulary = Success")
  vocabBook: () => request('/vocab-book'),
  vocabBookEnroll: (lang) => request('/vocab-book/enroll', { method: 'POST', body: JSON.stringify({ lang }) }),
  vocabBookTest: (n) => request(`/vocab-book/tests/${n}`),
  vocabBookSave: (n, w, example) => request(`/vocab-book/tests/${n}/words/${w}`, { method: 'PUT', body: JSON.stringify({ example }) }),
  vocabBookPdfUrl: (n) => `/api/vocab-book/tests/${n}/pdf`,
  grammar: () => request('/grammar'),
  grammarUnit: (id) => request(`/grammar/${id}`),
  grammarDiag: () => request('/grammar/diagnostic'),
  grammarDiagStart: () => request('/grammar/diagnostic/start', { method: 'POST' }),
  grammarDiagSave: (id, answers) => request(`/grammar/diagnostic/${id}/answers`, { method: 'PUT', body: JSON.stringify({ answers }) }),
  grammarDiagFinish: (id) => request(`/grammar/diagnostic/${id}/finish`, { method: 'POST' }),
  grammarDiagDiscard: (id) => request(`/grammar/diagnostic/${id}`, { method: 'DELETE' }),
  grammarDiagResult: (id) => request(`/grammar/diagnostic/${id}`),
  vocabBookCards: (n) => request(`/vocab-book/tests/${n}/flashcards`),
  // my own flashcard decks
  myDecks: () => request('/my-vocab/decks'),
  myDeck: (id) => request(`/my-vocab/decks/${id}`),
  createDeck: (title, color) => request('/my-vocab/decks', { method: 'POST', body: JSON.stringify({ title, color }) }),
  updateDeck: (id, data) => request(`/my-vocab/decks/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteDeck: (id) => request(`/my-vocab/decks/${id}`, { method: 'DELETE' }),
  addCards: (id, cards) => request(`/my-vocab/decks/${id}/cards`, { method: 'POST', body: JSON.stringify({ cards }) }),
  updateCard: (id, data) => request(`/my-vocab/cards/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteCard: (id) => request(`/my-vocab/cards/${id}`, { method: 'DELETE' }),
  saveDeckRound: (id, known, learning) => request(`/my-vocab/decks/${id}/known`, { method: 'PUT', body: JSON.stringify({ known, learning }) }),
  task1Models: () => request('/task1-models'),
  task1Model: (id) => request(`/task1-models/${id}`),
  deckPdfUrl: (id) => `/api/my-vocab/decks/${id}/pdf`,
  saveWords: (deck_title, cards) => request('/my-vocab/save', { method: 'POST', body: JSON.stringify({ deck_title, cards }) }),
  savedWords: (words) => request(`/my-vocab/saved?words=${encodeURIComponent(words.join('|'))}`),
  vocabQuizResult: (source, score, total) => request('/my-vocab/quiz-results', { method: 'POST', body: JSON.stringify({ source, score, total }) }),
  vocabQuizResults: () => request('/my-vocab/quiz-results'),
  adminVocabBookStudents: () => request('/vocab-book/admin/students'),
  adminVocabBookSetLang: (id, lang) => request(`/vocab-book/admin/students/${id}`, { method: 'PUT', body: JSON.stringify({ lang }) }),
  adminVocabBookStudent: (id) => request(`/vocab-book/admin/students/${id}`),
  adminVocabBookStudentTest: (id, n) => request(`/vocab-book/admin/students/${id}/tests/${n}`),
  adminVocabBookPdfUrl: (id, n) => `/api/vocab-book/admin/students/${id}/tests/${n}/pdf`,
  // speaking simulation
  speakingSims: () => request('/speaking-sim'),
  speakingSim: (id) => request(`/speaking-sim/sets/${id}`),
  speakingSimFinished: (id, seconds) => request(`/speaking-sim/sets/${id}/finished`, { method: 'POST', body: JSON.stringify({ seconds }) }),
  speakingSimAudioUrl: (key) => `/api/speaking-sim/audio/${encodeURIComponent(key)}`,
  adminSpeakingSims: () => request('/speaking-sim/admin'),
  adminSpeakingSim: (id) => request(`/speaking-sim/admin/sets/${id}`),
  adminCreateSpeakingSim: (data) => request('/speaking-sim/admin/sets', { method: 'POST', body: JSON.stringify(data) }),
  adminUpdateSpeakingSim: (id, data) => request(`/speaking-sim/admin/sets/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  adminDeleteSpeakingSim: (id) => request(`/speaking-sim/admin/sets/${id}`, { method: 'DELETE' }),
  adminUploadSimAudio: (blob, name = 'clip.webm') => { const f = new FormData(); f.append('file', blob, name); return request('/speaking-sim/admin/audio', { method: 'POST', body: f }); },
  adminSaveSimSettings: (data) => request('/speaking-sim/admin/settings', { method: 'PUT', body: JSON.stringify(data) }),
  // analysis studio
  getAnalysis: (kind, id) => request(`/analysis/${kind}/${id}`),
  saveAnalysis: (kind, id, data) => request(`/analysis/${kind}/${id}`, { method: 'PUT', body: JSON.stringify({ data }) }),
  analysisPdfUrl: (kind, id) => `/api/analysis/${kind}/${id}/pdf`,
  // listening & reading trainer
  trainerHome: () => request('/trainer'),
  trainerType: (id) => request(`/trainer/types/${id}`),
  trainerTask: (id) => request(`/trainer/tasks/${id}`),
  trainerProgress: (id, correct, total) => request(`/trainer/tasks/${id}/progress`, { method: 'POST', body: JSON.stringify({ correct, total }) }),
  adminTrainerTypes: () => request('/trainer/admin'),
  adminTrainerType: (id) => request(`/trainer/admin/types/${id}`),
  adminUpdateTrainerType: (id, data) => request(`/trainer/admin/types/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  adminCreateTrainerTask: (typeId, body) => request(`/trainer/admin/types/${typeId}/tasks`, { method: 'POST', body: body instanceof FormData ? body : JSON.stringify(body) }),
  adminUpdateTrainerTask: (id, body) => request(`/trainer/admin/tasks/${id}`, { method: 'PUT', body: body instanceof FormData ? body : JSON.stringify(body) }),
  adminDeleteTrainerTask: (id) => request(`/trainer/admin/tasks/${id}`, { method: 'DELETE' }),
  // planner
  plannerTasks: (day) => request(`/planner/tasks?day=${day}`),
  plannerAddTask: (day, text) => request('/planner/tasks', { method: 'POST', body: JSON.stringify({ day, text }) }),
  plannerUpdateTask: (id, data) => request(`/planner/tasks/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  plannerDeleteTask: (id) => request(`/planner/tasks/${id}`, { method: 'DELETE' }),
  plannerChallenges: () => request('/planner/challenges'),
  plannerCreateChallenge: (data) => request('/planner/challenges', { method: 'POST', body: JSON.stringify(data) }),
  plannerUpdateChallenge: (id, data) => request(`/planner/challenges/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  plannerDeleteChallenge: (id) => request(`/planner/challenges/${id}`, { method: 'DELETE' }),
  plannerCheck: (id, day_index, task_index, checked) => request(`/planner/challenges/${id}/check`, { method: 'POST', body: JSON.stringify({ day_index, task_index, checked }) }),
  adminChallengeTemplates: () => request('/planner/templates'),
  adminCreateChallengeTemplate: (data) => request('/planner/templates', { method: 'POST', body: JSON.stringify(data) }),
  adminUpdateChallengeTemplate: (id, data) => request(`/planner/templates/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  adminDeleteChallengeTemplate: (id) => request(`/planner/templates/${id}`, { method: 'DELETE' }),
  listMemoryTexts: () => request('/memory-reading'),
  getMemoryText: (id) => request(`/memory-reading/${id}`),
  adminMemoryTexts: () => request('/memory-reading/admin'),
  adminCreateMemoryText: (data) => request('/memory-reading/admin', { method: 'POST', body: JSON.stringify(data) }),
  adminUpdateMemoryText: (id, data) => request(`/memory-reading/admin/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  adminDeleteMemoryText: (id) => request(`/memory-reading/admin/${id}`, { method: 'DELETE' }),
  navSettings: () => request('/settings/nav'),
  saveNavSettings: (data) => request('/settings/nav', { method: 'PUT', body: JSON.stringify(data) }),
  speakingPracticeParts: () => request('/speaking-practice/parts'),
  randomSpeakingTopic: (part, exclude = []) => request(`/speaking-practice/random?part=${part}&exclude=${exclude.join(',')}`),
  adminSpeakingTopics: () => request('/speaking-practice/admin'),
  adminCreateSpeakingTopic: (data) => request('/speaking-practice/admin', { method: 'POST', body: JSON.stringify(data) }),
  adminBulkSpeakingTopics: (topics) => request('/speaking-practice/admin/bulk', { method: 'POST', body: JSON.stringify({ topics }) }),
  adminUpdateSpeakingTopic: (id, data) => request(`/speaking-practice/admin/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  adminDeleteSpeakingTopic: (id) => request(`/speaking-practice/admin/${id}`, { method: 'DELETE' }),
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
  studentStudy: (id) => request(`/study/admin/student/${id}?tz=${encodeURIComponent(localTz())}`),

  // courses (student)
  listCourses: () => request('/courses'),
  getCourse: (idOrSlug) => request(`/courses/${encodeURIComponent(idOrSlug)}`),
  requestCourse: (id, message) => request(`/courses/${id}/request`, { method: 'POST', body: JSON.stringify({ message }) }),
  courseStats: (id) => request(`/courses/${id}/stats`),
  courseSearch: (id, q) => request(`/courses/${id}/search?q=${encodeURIComponent(q)}`),
  courseBookmarks: (id) => request(`/courses/${id}/bookmarks`),
  courseNotes: (id) => request(`/courses/${id}/notes`),
  getCourseLesson: (cid, lid) => request(`/courses/${cid}/lessons/${lid}`),
  lessonTime: (cid, lid, seconds, timer_running) => request(`/courses/${cid}/lessons/${lid}/time`, { method: 'POST', body: JSON.stringify({ seconds, timer_running }) }),
  completeLesson: (cid, lid, completed) => request(`/courses/${cid}/lessons/${lid}/complete`, { method: 'PUT', body: JSON.stringify({ completed }) }),
  bookmarkLesson: (cid, lid, on) => request(`/courses/${cid}/lessons/${lid}/bookmark`, { method: on ? 'PUT' : 'DELETE' }),
  saveLessonNote: (cid, lid, body) => request(`/courses/${cid}/lessons/${lid}/note`, { method: 'PUT', body: JSON.stringify({ body }) }),
  saveExerciseDraft: (cid, exId, answers) => request(`/courses/${cid}/exercises/${exId}/draft`, { method: 'PUT', body: JSON.stringify({ answers }) }),
  submitExercise: (cid, exId, answers) => request(`/courses/${cid}/exercises/${exId}/submit`, { method: 'POST', body: JSON.stringify({ answers }) }),

  // courses (admin)
  adminCourses: () => request('/courses/admin/list'),
  adminCreateCourse: (data) => request('/courses/admin/courses', { method: 'POST', body: JSON.stringify(data) }),
  adminUpdateCourse: (id, data) => request(`/courses/admin/courses/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  adminDeleteCourse: (id) => request(`/courses/admin/courses/${id}`, { method: 'DELETE' }),
  adminCourseStructure: (id) => request(`/courses/admin/courses/${id}/structure`),
  adminCreateModule: (cid, data) => request(`/courses/admin/courses/${cid}/modules`, { method: 'POST', body: JSON.stringify(data) }),
  adminUpdateModule: (id, data) => request(`/courses/admin/modules/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  adminDeleteModule: (id) => request(`/courses/admin/modules/${id}`, { method: 'DELETE' }),
  adminMergeModule: (id, into) => request(`/courses/admin/modules/${id}/merge`, { method: 'POST', body: JSON.stringify({ into }) }),
  adminReorderModules: (cid, ids) => request(`/courses/admin/courses/${cid}/modules/reorder`, { method: 'POST', body: JSON.stringify({ ids }) }),
  adminCreateLesson: (mid, data) => request(`/courses/admin/modules/${mid}/lessons`, { method: 'POST', body: JSON.stringify(data) }),
  adminGetLesson: (id) => request(`/courses/admin/lessons/${id}`),
  adminUpdateLesson: (id, data) => request(`/courses/admin/lessons/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  adminDeleteLesson: (id) => request(`/courses/admin/lessons/${id}`, { method: 'DELETE' }),
  adminReorderLessons: (mid, ids) => request(`/courses/admin/modules/${mid}/lessons/reorder`, { method: 'POST', body: JSON.stringify({ ids }) }),
  adminCreateExercise: (lid, data) => request(`/courses/admin/lessons/${lid}/exercises`, { method: 'POST', body: JSON.stringify(data) }),
  adminUpdateExercise: (id, data) => request(`/courses/admin/exercises/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  adminDeleteExercise: (id) => request(`/courses/admin/exercises/${id}`, { method: 'DELETE' }),
  adminUploadCourseImage: (cid, formData) => request(`/courses/admin/courses/${cid}/assets`, { method: 'POST', body: formData }),
  adminCourseAccess: (cid) => request(`/courses/admin/courses/${cid}/access`),
  adminGrantAccess: (cid, uid, data) => request(`/courses/admin/courses/${cid}/access/${uid}`, { method: 'PUT', body: JSON.stringify(data) }),
  adminRevokeAccess: (cid, uid) => request(`/courses/admin/courses/${cid}/access/${uid}`, { method: 'DELETE' }),
  adminDecideRequest: (rid, data) => request(`/courses/admin/requests/${rid}`, { method: 'PUT', body: JSON.stringify(data) }),
  adminCourseProgress: (cid) => request(`/courses/admin/courses/${cid}/progress`),
  adminCourseStudent: (cid, uid) => request(`/courses/admin/courses/${cid}/students/${uid}`),
  adminCourseSubmissions: (cid, status) => request(`/courses/admin/courses/${cid}/submissions?status=${status || 'submitted'}`),
  adminAttemptFeedback: (id, data) => request(`/courses/admin/attempts/${id}/feedback`, { method: 'PUT', body: JSON.stringify(data) }),
  adminResetAttempts: (exId, uid) => request(`/courses/admin/exercises/${exId}/attempts/${uid}`, { method: 'DELETE' })
};
