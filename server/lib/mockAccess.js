// lib/mockAccess.js — may this user open the tests of this mock?
// Staff always; students when a teacher approved their request. Students who
// had already submitted a section of the mock before access control existed
// keep their access, so nobody is locked out halfway through.
const { query } = require('../db/db');
const { ensureFeatureSchema } = require('./featureSchema');

async function hasMockAccess(user, mockId) {
  if (!mockId) return true;
  if (!user) return false;
  if (['admin', 'assistant'].includes(user.role)) return true;
  await ensureFeatureSchema();
  const { rows } = await query(
    `SELECT EXISTS (SELECT 1 FROM mock_access WHERE mock_id = $1 AND user_id = $2 AND status = 'approved')
         OR EXISTS (SELECT 1 FROM attempts a JOIN tests t ON t.id = a.test_id WHERE t.mock_id = $1 AND a.user_id = $2) AS ok`,
    [mockId, user.userId]);
  return !!rows[0]?.ok;
}

const MSG = 'Your teacher hasn’t opened this mock test for you yet. Request access in Mock Center.';
const NO_ACCESS = { error: MSG, code: 'mock_access', message: MSG };

module.exports = { hasMockAccess, NO_ACCESS };
