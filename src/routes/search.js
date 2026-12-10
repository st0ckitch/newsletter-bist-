// Search behind the panel's command palette (Ctrl/Cmd+K): stories, events
// and - for administrators - people, matched on a few words. Everyone signed
// in already sees every story and event in the lists, so results follow the
// same rule; a result opens its edit page only for people who may edit it.
const express = require('express');
const { db } = require('../db');
const { requireLogin, canEditRecord } = require('../auth');
const { canAdminister } = require('../roles');
const { SECTIONS } = require('../sections');

const router = express.Router();

const STATUS = { approved: 'checked', pending: 'awaiting check', rejected: 'sent back' };

router.get('/api/search', requireLogin, (req, res) => {
  const q = String(req.query.q || '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 80);
  if (q.length < 2) return res.json({ q, results: [] });
  const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

  const stories = db
    .prepare(
      `SELECT id, title, section, week_start, review_status, created_by FROM news
       WHERE title LIKE ? ESCAPE '\\' OR body LIKE ? ESCAPE '\\'
       ORDER BY (title LIKE ? ESCAPE '\\') DESC, week_start DESC, id DESC LIMIT 8`
    )
    .all(like, like, like)
    .map((n) => ({
      type: 'story',
      title: n.title,
      meta: [SECTIONS[n.section] || n.section, `week of ${n.week_start}`, STATUS[n.review_status] || n.review_status]
        .filter(Boolean)
        .join(' · '),
      href: canEditRecord(req.user, n) ? `/news/${n.id}/edit` : '/news',
    }));

  const events = db
    .prepare(
      `SELECT id, title, event_date, end_date, time_note, location, created_by FROM events
       WHERE title LIKE ? ESCAPE '\\' OR location LIKE ? ESCAPE '\\'
       ORDER BY event_date DESC LIMIT 6`
    )
    .all(like, like)
    .map((e) => ({
      type: 'event',
      title: e.title,
      meta: [e.end_date && e.end_date !== e.event_date ? `${e.event_date} - ${e.end_date}` : e.event_date, e.time_note, e.location]
        .filter(Boolean)
        .join(' · '),
      href: canEditRecord(req.user, e) ? `/events/${e.id}/edit` : '/events',
    }));

  const people = canAdminister(req.user)
    ? db
        .prepare(
          `SELECT id, name, email, role FROM users
           WHERE name LIKE ? ESCAPE '\\' OR email LIKE ? ESCAPE '\\'
           ORDER BY name LIMIT 5`
        )
        .all(like, like)
        .map((u) => ({ type: 'person', title: u.name || u.email, meta: `${u.role} · ${u.email}`, href: '/users' }))
    : [];

  res.json({ q, results: [...stories, ...events, ...people] });
});

module.exports = router;
