import { Routes, Route, Navigate } from 'react-router-dom';
import ProtectedRoute from './components/ProtectedRoute';
import { useAuth } from './context/AuthContext';
import StudentLayout from './components/StudentLayout';
import AdminLayout from './components/AdminLayout';

import Login from './pages/Login';
import Signup from './pages/Signup';
import VerifyEmail from './pages/VerifyEmail';
import About from './pages/About';
import Dashboard from './pages/Dashboard';
import Analytics from './pages/Analytics';
import Practice from './pages/Practice';
import LessonView from './pages/LessonView';
import VocabularyHub from './pages/VocabularyHub';
import VocabularySets from './pages/VocabularySets';
import VocabularyStudy from './pages/VocabularyStudy';
import MockCenter from './pages/MockCenter';
import MockResults from './pages/MockResults';
import TestRunner from './pages/TestRunner';

import AdminStudents from './pages/admin/AdminStudents';
import AdminTests from './pages/admin/AdminTests';
import AdminLessons from './pages/admin/AdminLessons';
import AdminVocabulary from './pages/admin/AdminVocabulary';
import AdminMocks from './pages/admin/AdminMocks';
import AdminResults from './pages/admin/AdminResults';
import AdminGrading from './pages/admin/AdminGrading';
import AdminMessages from './pages/admin/AdminMessages';
import AdminMotivation from './pages/admin/AdminMotivation';
import AdminSheets from './pages/admin/AdminSheets';
import PublicResults from './pages/PublicResults';
import DictationRunner from './pages/DictationRunner';
import SpeakingWriting from './pages/SpeakingWriting';
import StudyTimer from './pages/StudyTimer';
import AdminStudio from './pages/admin/AdminStudio';
import AdminSpeaking from './pages/admin/AdminSpeaking';
import AdminStudy from './pages/admin/AdminStudy';
import AnalysisStudio from './pages/AnalysisStudio';
import AdminMockAccess from './pages/admin/AdminMockAccess';
import VocabBook, { VocabBookTest, VocabBookCards } from './pages/VocabBook';
import Grammar, { GrammarUnit } from './pages/Grammar';
import GrammarDiagnostic, { GrammarDiagnosticResult } from './pages/GrammarDiagnostic';
import AdminVocabBook from './pages/admin/AdminVocabBook';
import SpeakingSimulation from './pages/SpeakingSimulation';
import AdminSpeakingSim from './pages/admin/AdminSpeakingSim';
import Trainer, { TrainerType } from './pages/Trainer';
import Planner from './pages/Planner';
import AdminTrainer, { AdminTrainerTask } from './pages/admin/AdminTrainer';
import AdminChallenges from './pages/admin/AdminChallenges';
import { StudyTimerProvider } from './context/StudyTimerContext';
import { TrialProvider } from './context/TrialContext';
import AdminTrial from './pages/admin/AdminTrial';
import Account from './pages/Account';
import Courses from './pages/Courses';
import CourseHome from './pages/CourseHome';
import CourseLesson from './pages/CourseLesson';
import AdminCourses from './pages/admin/AdminCourses';
import AdminCourse from './pages/admin/AdminCourse';
import AdminSpeakingTopics from './pages/admin/AdminSpeakingTopics';
import MemoryReading from './pages/MemoryReading';
import AdminMemoryTexts from './pages/admin/AdminMemoryTexts';
import AdminSidebar from './pages/admin/AdminSidebar';
import ComingSoon from './pages/ComingSoon';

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
    </StudyTimerProvider>
    </TrialProvider>
  );
}
