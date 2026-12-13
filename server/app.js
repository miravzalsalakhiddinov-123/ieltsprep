require('dotenv').config();
const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const { corsOptionsDelegate, originGuard, securityHeaders } = require('./middleware/security');

const authRoutes = require('./routes/auth');
const testsRoutes = require('./routes/tests');
const attemptsRoutes = require('./routes/attempts');
const messagesRoutes = require('./routes/messages');
const motivationRoutes = require('./routes/motivation');
const lessonsRoutes = require('./routes/lessons');
const vocabRoutes = require('./routes/vocab');
const blogRoutes = require('./routes/blog');
const sheetsRoutes = require('./routes/sheets');
const dictationsRoutes = require('./routes/dictations');
const memoryReadingRoutes = require('./routes/memoryReading');
const analysisRoutes = require('./routes/analysis');
const trainerRoutes = require('./routes/trainer');
const plannerRoutes = require('./routes/planner');
const speakingSimRoutes = require('./routes/speakingSim');
const mockAccessRoutes = require('./routes/mockAccess');
const vocabBookRoutes = require('./routes/vocabBook');
const myVocabRoutes = require('./routes/myVocab');
const task1ModelsRoutes = require('./routes/task1Models');
const grammarRoutes = require('./routes/grammar');
const trialRoutes = require('./routes/trial');
const settingsRoutes = require('./routes/settings');
const writingRoutes = require('./routes/writing');
const speakingRoutes = require('./routes/speaking');
const speakingPracticeRoutes = require('./routes/speakingPractice');
const studyRoutes = require('./routes/study');
const coursesRoutes = require('./routes/courses');

// CLIENT_ORIGIN (comma separated) adds extra trusted client domains, e.g. a split
// client/server deploy. The production domain and the deploy's own host are
// always trusted. See middleware/security.js.

const app = express();

app.set('trust proxy', 1); // required on Vercel so secure:true cookies are set correctly
app.use(securityHeaders);
// Only trusted origins (ieltsready.uz, CLIENT_ORIGIN, APP_URL, the deploy's own
// domain, localhost in dev) get CORS access — see middleware/security.js.
app.use(cors(corsOptionsDelegate));
app.use('/api', originGuard);
app.use(express.json({ limit: '2mb' }));
app.use(cookieParser());

app.use('/api/auth', authRoutes);
app.use('/api/tests', testsRoutes);
app.use('/api/attempts', attemptsRoutes);
app.use('/api/messages', messagesRoutes);
app.use('/api/motivation', motivationRoutes);
app.use('/api/lessons', lessonsRoutes);
app.use('/api/vocab', vocabRoutes);
app.use('/api/blog', blogRoutes);
app.use('/api/sheets', sheetsRoutes);
app.use('/api/dictations', dictationsRoutes);
app.use('/api/memory-reading', memoryReadingRoutes);
app.use('/api/analysis', analysisRoutes);
app.use('/api/trainer', trainerRoutes);
app.use('/api/planner', plannerRoutes);
app.use('/api/speaking-sim', speakingSimRoutes);
app.use('/api/mock-access', mockAccessRoutes);
app.use('/api/vocab-book', vocabBookRoutes);
app.use('/api/my-vocab', myVocabRoutes);
app.use('/api/task1-models', task1ModelsRoutes);
app.use('/api/grammar', grammarRoutes);
app.use('/api/trial', trialRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/writing', writingRoutes);
app.use('/api/speaking-practice', speakingPracticeRoutes);
app.use('/api/speaking', speakingRoutes);
app.use('/api/study', studyRoutes);
app.use('/api/courses', coursesRoutes);

app.get('/api/health', (req, res) => res.json({ ok: true }));

// Global error handler — every route is now wrapped (see lib/wrapRouter.js)
// so thrown/rejected errors end up here instead of crashing the function
// silently. Without this, a config problem (e.g. a missing or wrong
// DATABASE_URL, SUPABASE_URL, SUPABASE_SERVICE_KEY, or JWT_SECRET env var)
// produced Vercel's own HTML error page, which the client couldn't parse as
// JSON — that's the "Request failed" message with no detail. This turns any
// such failure into a real JSON error instead, and logs the full error so
// it shows up in Vercel's function logs.
app.use((err, req, res, next) => {
  console.error('[unhandled]', err);
  if (res.headersSent) return next(err);
  res.status(500).json({ error: err.message || 'Internal server error' });
});

module.exports = app;
