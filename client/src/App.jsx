import { Routes, Route, Navigate } from 'react-router-dom';
import ProtectedRoute from './components/ProtectedRoute';
import StudentLayout from './components/StudentLayout';
import AdminLayout from './components/AdminLayout';

import Login from './pages/Login';
import Signup from './pages/Signup';
import VerifyEmail from './pages/VerifyEmail';
import About from './pages/About';
import Blog from './pages/Blog';
import Dashboard from './pages/Dashboard';
import Analytics from './pages/Analytics';
import Practice from './pages/Practice';
import LessonsHub from './pages/LessonsHub';
import Lessons from './pages/Lessons';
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
import AdminBlog from './pages/admin/AdminBlog';
import AdminSheets from './pages/admin/AdminSheets';
import PublicResults from './pages/PublicResults';

// 'full' (default, single combined deploy) | 'admin' | 'student' — set via the
// VITE_APP_MODE build-time env var when deploying admin and student panels as
// two separate Vercel projects/links. See DEPLOY.md.
const MODE = import.meta.env.VITE_APP_MODE || 'full';
const SHOW_STUDENT = MODE !== 'admin';
const SHOW_ADMIN = MODE !== 'student';

export default function App() {
  return (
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
      {SHOW_STUDENT && <Route path="/practice/:type/:testId/review/:attemptId" element={
        <ProtectedRoute role="student"><TestRunner reviewMode /></ProtectedRoute>
      } />}

      {/* Student area */}
      {SHOW_STUDENT && (
        <Route path="/" element={<ProtectedRoute role="student"><StudentLayout /></ProtectedRoute>}>
          <Route index element={<Navigate to="/dashboard" replace />} />
          <Route path="dashboard" element={<Dashboard />} />
          <Route path="analytics" element={<Analytics />} />
          <Route path="practice" element={<Practice />} />
          <Route path="about" element={<About />} />
          <Route path="blog" element={<Blog />} />
          <Route path="lessons" element={<LessonsHub />} />
          <Route path="lessons/view/:id" element={<LessonView />} />
          <Route path="lessons/:section" element={<Lessons />} />
          <Route path="vocabulary" element={<VocabularyHub />} />
          <Route path="vocabulary/set/:setId" element={<VocabularyStudy />} />
          <Route path="vocabulary/:categoryId" element={<VocabularySets />} />
          <Route path="mock" element={<MockCenter />} />
          <Route path="mock/results/:mockId" element={<MockResults />} />
        </Route>
      )}

      {/* Admin area */}
      {SHOW_ADMIN && (
        <Route path="/admin" element={<ProtectedRoute role="admin"><AdminLayout /></ProtectedRoute>}>
          <Route index element={<Navigate to="/admin/students" replace />} />
          <Route path="students" element={<AdminStudents />} />
          <Route path="tests" element={<AdminTests />} />
          <Route path="lessons" element={<AdminLessons />} />
          <Route path="vocabulary" element={<AdminVocabulary />} />
          <Route path="mocks" element={<AdminMocks />} />
          <Route path="results" element={<AdminResults />} />
          <Route path="sheets" element={<AdminSheets />} />
          <Route path="grading" element={<AdminGrading />} />
          <Route path="messages" element={<AdminMessages />} />
          <Route path="motivation" element={<AdminMotivation />} />
          <Route path="blog" element={<AdminBlog />} />
        </Route>
      )}

      <Route path="*" element={<Navigate to={MODE === 'admin' ? '/admin' : '/'} replace />} />
    </Routes>
  );
}
