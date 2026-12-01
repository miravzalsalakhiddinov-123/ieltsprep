// Imports bundled courses (server/course-content/<slug>/course.json) into the
// database the first time the server sees them. After that the database is
// the source of truth and admins edit content in the app; the bundle is only
// used again if the course is deleted.
const fs = require('fs');
const path = require('path');
const { pool } = require('../db/db');
const { blocksText, exerciseText, estimateMinutes } = require('./courseContent');

const CONTENT_DIR = path.join(__dirname, '..', 'course-content');
const BUNDLED = ['ielts-task1-ru'];

async function importCourse(slug) {
  const file = path.join(CONTENT_DIR, slug, 'course.json');
  if (!fs.existsSync(file)) return false;
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Lock so two cold-starting functions can't import twice.
    await client.query('SELECT pg_advisory_xact_lock(424242)');
    const exists = await client.query('SELECT id FROM courses WHERE slug = $1', [slug]);
    if (exists.rows[0]) { await client.query('ROLLBACK'); return false; }
    const { rows: [course] } = await client.query(
      `INSERT INTO courses (slug, title, subtitle, author, description, language, published, content_source)
       VALUES ($1, $2, $3, $4, $5, $6, true, $1) RETURNING id`,
      [slug, data.title, data.subtitle || null, data.author || null, data.description || null, data.language || 'ru']
    );
    const exByKey = Object.fromEntries((data.exercises || []).map(e => [e.key, e]));
    for (let mi = 0; mi < data.modules.length; mi++) {
      const m = data.modules[mi];
      const { rows: [mod] } = await client.query(
        'INSERT INTO course_modules (course_id, label, title, sort) VALUES ($1, $2, $3, $4) RETURNING id',
        [course.id, m.label || null, m.title, mi]
      );
      for (let li = 0; li < m.lessons.length; li++) {
        const L = m.lessons[li];
        const refs = (L.blocks || []).filter(b => b.type === 'exercise').map(b => b.ref);
        const text = [L.title, blocksText(L.blocks), ...refs.map(r => exByKey[r] ? exerciseText({ title: exByKey[r].title, data: exByKey[r] }) : '')].join(' ');
        const { rows: [lesson] } = await client.query(
          `INSERT INTO course_lessons (course_id, module_id, title, sort, blocks, search_text, minutes, source_page)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
          [course.id, mod.id, L.title, li, JSON.stringify(L.blocks || []), text, L.minutes || estimateMinutes(text), L.source_page || null]
        );
        for (const ref of refs) {
          const e = exByKey[ref];
          if (!e) continue;
          const { key, type, title, ...rest } = e;
          await client.query(
            'INSERT INTO course_exercises (course_id, lesson_id, key, type, title, data) VALUES ($1, $2, $3, $4, $5, $6)',
            [course.id, lesson.id, key, type, title || '', JSON.stringify(rest)]
          );
        }
      }
    }
    await client.query('COMMIT');
    console.log(`[courses] imported bundled course "${slug}"`);
    return true;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function importBundledCourses() {
  for (const slug of BUNDLED) await importCourse(slug);
}

// Path of a bundled image, or null. Only plain file names are accepted.
function bundledAssetPath(source, name) {
  if (!source || !/^[\w.-]+$/.test(source) || !/^[\w.-]+\.(webp|png|jpe?g|gif|svg)$/i.test(name)) return null;
  const p = path.join(CONTENT_DIR, source, 'images', name);
  return fs.existsSync(p) ? p : null;
}

module.exports = { importBundledCourses, importCourse, bundledAssetPath, CONTENT_DIR };
