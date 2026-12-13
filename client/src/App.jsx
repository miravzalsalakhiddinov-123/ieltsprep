import { lazy, Suspense } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import ProtectedRoute from './components/ProtectedRoute';
import { useAuth } from './context/AuthContext';
import StudentLayout from './components/StudentLayout';
import AdminLayout from './components/AdminLayout';

import Login from './pages/Login';

import { StudyTimerProvider } from './context/StudyTimerContext';
import { TrialProvider } from './context/TrialContext';
import ComingSoon from './pages/ComingSoon';


// Pages load on demand (code splitting) so the first visit downloads far less.
const Signup = lazy(() => import('./pages/Signup'));
const VerifyEmail = lazy(() => import('./pages/VerifyEmail'));
const About = lazy(() => import('./pages/About'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Analytics = lazy(() => import('./pages/Analytics'));
const Practice = lazy(() => import('./pages/Practice'));
const LessonView = lazy(() => import('./pages/LessonView'));
const VocabularyHub = lazy(() => import('./pages/VocabularyHub'));
const VocabularySets = lazy(() => import('./pages/VocabularySets'));
const VocabularyStudy = lazy(() => import('./pages/VocabularyStudy'));
const DeckPage = lazy(() => import('./pages/MyVocab'));
const Task1ModelPage = lazy(() => import('./pages/Task1Models'));
const MockCenter = lazy(() => import('./pages/MockCenter'));
const MockResults = lazy(() => import('./pages/MockResults'));
const TestRunner = lazy(() => import('./pages/TestRunner'));
const AdminStudents = lazy(() => import('./pages/admin/AdminStudents'));
const AdminTests = lazy(() => import('./pages/admin/AdminTests'));
const AdminLessons = lazy(() => import('./pages/admin/AdminLessons'));
const AdminVocabulary = lazy(() => import('./pages/admin/AdminVocabulary'));
const AdminMocks = lazy(() => import('./pages/admin/AdminMocks'));
const AdminResults = lazy(() => import('./pages/admin/AdminResults'));
const AdminGrading = lazy(() => import('./pages/admin/AdminGrading'));
const AdminMessages = lazy(() => import('./pages/admin/AdminMessages'));
const AdminMotivation = lazy(() => import('./pages/admin/AdminMotivation'));
const AdminSheets = lazy(() => import('./pages/admin/AdminSheets'));
const PublicResults = lazy(() => import('./pages/PublicResults'));
const DictationRunner = lazy(() => import('./pages/DictationRunner'));
const SpeakingWriting = lazy(() => import('./pages/SpeakingWriting'));
const StudyTimer = lazy(() => import('./pages/StudyTimer'));
const AdminStudio = lazy(() => import('./pages/admin/AdminStudio'));
const AdminSpeaking = lazy(() => import('./pages/admin/AdminSpeaking'));
const AdminStudy = lazy(() => import('./pages/admin/AdminStudy'));
const AnalysisStudio = lazy(() => import('./pages/AnalysisStudio'));
const AdminMockAccess = lazy(() => import('./pages/admin/AdminMockAccess'));
const VocabBook = lazy(() => import('./pages/VocabBook'));
const VocabBookTest = lazy(() => import('./pages/VocabBook').then(m => ({ default: m.VocabBookTest })));
const VocabBookCards = lazy(() => import('./pages/VocabBook').then(m => ({ default: m.VocabBookCards })));
const Grammar = lazy(() => import('./pages/Grammar'));
const GrammarUnit = lazy(() => import('./pages/Grammar').then(m => ({ default: m.GrammarUnit })));
const GrammarDiagnostic = lazy(() => import('./pages/GrammarDiagnostic'));
const GrammarDiagnosticResult = lazy(() => import('./pages/GrammarDiagnostic').then(m => ({ default: m.GrammarDiagnosticResult })));
const AdminVocabBook = lazy(() => import('./pages/admin/AdminVocabBook'));
const SpeakingSimulation = lazy(() => import('./pages/SpeakingSimulation'));
const AdminSpeakingSim = lazy(() => import('./pages/admin/AdminSpeakingSim'));
const Trainer = lazy(() => import('./pages/Trainer'));
const TrainerType = lazy(() => import('./pages/Trainer').then(m => ({ default: m.TrainerType })));
const Planner = lazy(() => import('./pages/Planner'));
const AdminTrainer = lazy(() => import('./pages/admin/AdminTrainer'));
const AdminTrainerTask = lazy(() => import('./pages/admin/AdminTrainer').then(m => ({ default: m.AdminTrainerTask })));
const AdminChallenges = lazy(() => import('./pages/admin/AdminChallenges'));
const AdminTrial = lazy(() => import('./pages/admin/AdminTrial'));
const Account = lazy(() => import('./pages/Account'));
const Courses = lazy(() => import('./pages/Courses'));
const CourseHome = lazy(() => import('./pages/CourseHome'));
const CourseLesson = lazy(() => import('./pages/CourseLesson'));
const AdminCourses = lazy(() => import('./pages/admin/AdminCourses'));
const AdminCourse = lazy(() => import('./pages/admin/AdminCourse'));
const AdminSpeakingTopics = lazy(() => import('./pages/admin/AdminSpeakingTopics'));
const MemoryReading = lazy(() => import('./pages/MemoryReading'));
const AdminMemoryTexts = lazy(() => import('./pages/admin/AdminMemoryTexts'));
const AdminSidebar = lazy(() => import('./pages/admin/AdminSidebar'));

export function PageFallback() {
  return <div className="page-loading" aria-busy="true" style={{ padding: 40, textAlign: 'center', color: 'var(--muted, #888)' }}>Loading…</div>;
}

// 'full' (default, single combined deploy) | 'admin' | 'student' — set via the
// VITE_APP_MODE build-time env var when deploying admin and student panels as
// two separate Vercel projects/links. See DEPLOY.md.
const MODE = import.meta.env.VITE_APP_MODE || 'full';
const SHOW_STUDENT = MODE !== 'admin';
const SHOW_ADMIN = MODE !== 'student';

// Pages only the owner admin may open (an assistant is sent back to Students).
function OwnerOnly({ children }) {
  const { user } = useAuth();
  if (user && user.role !== 'admin') return <Navigate to="/admin/students" replace />;
  return children;
}

export default function App() {
  return (
    <TrialProvider>
    <StudyTimerProvider>
    <Suspense fallback={<PageFallback />}>
    <Routes>
      <Route path="/login" element={<Login />} />

      {/* Public results table — no login, available in every deploy mode */}
      <Route path="/results/:token" element={<PublicResults />} />
      {SHOW_STUDENT && <Route path="/signup" element={<Signup />} />}
      {SHOW_STUDENT && <Route path="/verify-email" element={<VerifyEmail />} />}

      {/* Fullscreen test-taking routes — no sidebar layout */}
      {SHOW_STUDENT && <Route path="/practice/:type/:testId" element={
        <ProtectedRoute role="student"><TestRunner /></ProtectedRoute>
      } />}
      {SHOW_STUDENT && <Route path="/practice/:type/:testId/analyze" element={
        <ProtectedRoute role="student"><AnalysisStudio kind="test" /></ProtectedRoute>
      } />}
      {SHOW_STUDENT && <Route path="/speaking-sim/:id" element={
        <ProtectedRoute role="student"><SpeakingSimulation /></ProtectedRoute>
      } />}
      {SHOW_STUDENT && <Route path="/trainer/task/:taskId" element={
        <ProtectedRoute role="student"><AnalysisStudio kind="trainer" /></ProtectedRoute>
      } />}
      {SHOW_STUDENT && <Route path="/dictation/:id" element={
        <ProtectedRoute role="student"><DictationRunner /></ProtectedRoute>
      } />}
      {SHOW_STUDENT && <Route path="/practice/:type/:testId/review/:attemptId" element={
        <ProtectedRoute role="student"><TestRunner reviewMode /></ProtectedRoute>
      } />}

      {/* Student area */}
      {SHOW_STUDENT && (
        <Route path="/" element={<ProtectedRoute role="student"><StudentLayout /></ProtectedRoute>}>
          <Route index element={<Navigate to="/dashboard" replace />} />
          <Route path="dashboard" element={<Dashboard />} />
          <Route path="analytics" element={<Analytics />} />
          <Route path="speaking-writing" element={<SpeakingWriting />} />
          <Route path="speaking-writing/samples/:id" element={<LessonView />} />
          <Route path="writing/task1-models/:id" element={<Task1ModelPage />} />
          <Route path="memory-reading/:id" element={<MemoryReading />} />
          <Route path="soon/:key" element={<ComingSoon />} />
          <Route path="study" element={<StudyTimer />} />
          <Route path="trainer" element={<Trainer />} />
          <Route path="trainer/:typeId" element={<TrainerType />} />
          <Route path="planner" element={<Planner />} />
          <Route path="account" element={<Account />} />
          <Route path="practice" element={<Practice />} />
          <Route path="about" element={<About />} />
          {/* Learn was replaced by Courses; samples now live in Speaking & Writing. */}
          <Route path="blog" element={<Navigate to="/courses" replace />} />
          <Route path="courses" element={<Courses />} />
          <Route path="courses/:slug" element={<CourseHome />} />
          <Route path="courses/:slug/lessons/:lessonId" element={<CourseLesson />} />
          <Route path="lessons" element={<Navigate to="/courses" replace />} />
          <Route path="lessons/view/:id" element={<LessonView />} />
          <Route path="lessons/*" element={<Navigate to="/courses" replace />} />
          <Route path="vocabulary" element={<VocabularyHub />} />
          <Route path="vocabulary/book" element={<VocabBook />} />
          <Route path="vocabulary/book/:n" element={<VocabBookTest />} />
          <Route path="vocabulary/book/:n/cards" element={<VocabBookCards />} />
          <Route path="vocabulary/my/:id" element={<DeckPage />} />
          <Route path="grammar" element={<Grammar />} />
          <Route path="grammar/diagnostic" element={<GrammarDiagnostic />} />
          <Route path="grammar/diagnostic/:did" element={<GrammarDiagnosticResult />} />
          <Route path="grammar/:id" element={<GrammarUnit />} />
          <Route path="vocabulary/set/:setId" element={<VocabularyStudy />} />
          <Route path="vocabulary/:categoryId" element={<VocabularySets />} />
          <Route path="mock" element={<MockCenter />} />
          <Route path="mock/results/:mockId" element={<MockResults />} />
        </Route>
      )}

      {/* Admin area */}
      {SHOW_ADMIN && (
        <Route path="/admin" element={<ProtectedRoute roles={['admin', 'assistant']}><AdminLayout /></ProtectedRoute>}>
          <Route index element={<Navigate to="/admin/students" replace />} />
          <Route path="students" element={<AdminStudents />} />
          <Route path="tests" element={<OwnerOnly><AdminTests /></OwnerOnly>} />
          <Route path="lessons" element={<OwnerOnly><AdminLessons /></OwnerOnly>} />
          <Route path="vocabulary" element={<OwnerOnly><AdminVocabulary /></OwnerOnly>} />
          <Route path="mocks" element={<OwnerOnly><AdminMocks /></OwnerOnly>} />
          <Route path="mock-access" element={<AdminMockAccess />} />
          <Route path="vocab-book" element={<AdminVocabBook />} />
          <Route path="results" element={<AdminResults />} />
          <Route path="sheets" element={<AdminSheets />} />
          <Route path="grading" element={<AdminGrading />} />
          <Route path="studio" element={<AdminStudio />} />
          <Route path="studio/:attemptId" element={<AdminStudio />} />
          <Route path="speaking" element={<AdminSpeaking />} />
          <Route path="study" element={<AdminStudy />} />
          <Route path="account" element={<Account />} />
          <Route path="courses" element={<AdminCourses />} />
          <Route path="courses/:courseId" element={<AdminCourse />} />
          <Route path="courses/preview/:slug" element={<CourseHome base="/admin/courses/preview" backTo="/admin/courses" backLabel="Course management" />} />
          <Route path="courses/preview/:slug/lessons/:lessonId" element={<CourseLesson base="/admin/courses/preview" />} />
          <Route path="messages" element={<AdminMessages />} />
          <Route path="motivation" element={<OwnerOnly><AdminMotivation /></OwnerOnly>} />
          <Route path="speaking-topics" element={<OwnerOnly><AdminSpeakingTopics /></OwnerOnly>} />
          <Route path="memory-reading" element={<OwnerOnly><AdminMemoryTexts /></OwnerOnly>} />
          <Route path="memory-reading/:id" element={<MemoryReading backTo="/admin/memory-reading" />} />
          <Route path="sidebar" element={<OwnerOnly><AdminSidebar /></OwnerOnly>} />
          <Route path="trainer" element={<OwnerOnly><AdminTrainer /></OwnerOnly>} />
          <Route path="trainer/:typeId" element={<OwnerOnly><AdminTrainer /></OwnerOnly>} />
          <Route path="trainer/:typeId/task/:taskId" element={<OwnerOnly><AdminTrainerTask /></OwnerOnly>} />
          <Route path="speaking-sim" element={<OwnerOnly><AdminSpeakingSim /></OwnerOnly>} />
          <Route path="speaking-sim/:id" element={<OwnerOnly><AdminSpeakingSim /></OwnerOnly>} />
          <Route path="challenges" element={<OwnerOnly><AdminChallenges /></OwnerOnly>} />
          <Route path="trial" element={<OwnerOnly><AdminTrial /></OwnerOnly>} />
        </Route>
      )}

      <Route path="*" element={<Navigate to={MODE === 'admin' ? '/admin' : '/'} replace />} />
    </Routes>
    </Suspense>
    </StudyTimerProvider>
    </TrialProvider>
  );
}
