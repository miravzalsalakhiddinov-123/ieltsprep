// routes/settings.js — small site-wide settings the admin controls.
// "nav": which student sidebar items show a "Soon" tag (and open a
// coming-soon page instead of the feature), plus extra placeholder items.
const express = require('express');
const { query } = require('../db/db');
const { requireAuth, requireRole } = require('../middleware/auth');
const wrapRouter = require('../lib/wrapRouter');
const { featureSchemaMiddleware } = require('../lib/featureSchema');

const router = wrapRouter(express.Router());
router.use(featureSchemaMiddleware);

const NAV_KEYS = ['dashboard', 'practice', 'speaking-writing', 'mock', 'study', 'courses', 'vocabulary', 'grammar', 'analytics', 'about'];
const GROUPS = ['main', 'learning', 'more'];
const ICONS = ['sparkles', 'book', 'mic', 'pen', 'headphones', 'trophy', 'users', 'calendar', 'video', 'message', 'target', 'layers'];
const DEFAULT_NAV = { soon: ['vocabulary'], custom: [] };

async function getNav() {
  const { rows } = await query("SELECT value FROM app_settings WHERE key = 'nav'");
  return rows[0]?.value || DEFAULT_NAV;
}

router.get('/nav', requireAuth, async (req, res) => {
  res.json(await getNav());
});

router.put('/nav', requireAuth, requireRole('admin'), async (req, res) => {
  const b = req.body || {};
  const soon = [...new Set((Array.isArray(b.soon) ? b.soon : []).filter(k => NAV_KEYS.includes(k) && k !== 'dashboard'))];
  const custom = (Array.isArray(b.custom) ? b.custom : []).slice(0, 8).map((c, i) => ({
    id: String(c?.id || `c${Date.now()}${i}`).replace(/[^\w-]/g, '').slice(0, 40) || `c${i}`,
    label: String(c?.label ?? '').replace(/\s+/g, ' ').trim().slice(0, 30),
    note: String(c?.note ?? '').replace(/\s+/g, ' ').trim().slice(0, 200),
    group: GROUPS.includes(c?.group) ? c.group : 'learning',
    icon: ICONS.includes(c?.icon) ? c.icon : 'sparkles'
  })).filter(c => c.label);
  const value = { soon, custom };
  await query(
    `INSERT INTO app_settings (key, value, updated_at) VALUES ('nav', $1, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [JSON.stringify(value)]
  );
  res.json(value);
});

module.exports = router;
module.exports.NAV_KEYS = NAV_KEYS;
