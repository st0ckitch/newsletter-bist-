// What every signed-in page's frame shows around its content: the page it
// is on (to light up the menu), the issue being put together and the moment
// its draft is built (the sidebar counts down to it), and how many stories
// wait for this person's check (a badge on News).
const { db, getSetting } = require('./db');
const { generationWeekStart, generationDay, generationTimeLabel } = require('./appweek');
const { isReviewer, canReviewSection } = require('./roles');

// The UTC instant of a wall-clock time in a time zone:
// ('2026-12-10', '18:00', 'Asia/Tbilisi') -> 2026-12-10T14:00:00.000Z.
function zonedInstant(dateStr, timeStr, tz) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const parts = {};
  for (const p of new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(new Date(guess))) {
    parts[p.type] = p.value;
  }
  const wall = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
  return new Date(guess - (wall - guess));
}

// "Thu 10 Dec"
function shortDay(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}

function pendingReviewCount(user) {
  if (!isReviewer(user)) return 0;
  return db
    .prepare("SELECT section FROM news WHERE review_status = 'pending'")
    .all()
    .filter((n) => canReviewSection(user, n.section)).length;
}

function shellLocals(req, res, next) {
  res.locals.currentPath = req.path;
  res.locals.shell = null;
  // Only full pages need the frame's data: not form posts, the JSON API or
  // the newsletter HTML shown inside the preview frame.
  if (!req.user || req.method !== 'GET' || req.path.startsWith('/api/') || req.path.endsWith('.html')) return next();
  try {
    const week = generationWeekStart();
    const day = generationDay(week);
    const time = generationTimeLabel();
    res.locals.shell = {
      issueDay: day,
      issueLabel: shortDay(day),
      buildAt: zonedInstant(day, time, getSetting('timezone') || 'Asia/Tbilisi').toISOString(),
      buildTime: time,
      reviewCount: pendingReviewCount(req.user),
    };
  } catch (err) {
    // The frame works without it; the page itself must never fail over it.
    console.error('[shell]', err.message);
  }
  next();
}

module.exports = { shellLocals, zonedInstant, shortDay };
