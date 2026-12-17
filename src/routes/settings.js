const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const cron = require('node-cron');
const sharp = require('sharp');
const { allSettings, getSetting, setSetting } = require('../db');
const { requireManager, csrfOk } = require('../auth');
const { upload, isRealImage, removeFiles, shrinkUpload } = require('../uploads');
const mailchimp = require('../mailchimp');
const scheduler = require('../scheduler');
const config = require('../config');
const { refreshPartners, partnersStatus } = require('../partners');
const { storageReport, tidyStorage, lastTidy } = require('../storage');

const router = express.Router();

function settingsLocals(overrides = {}) {
  return {
    settings: allSettings(),
    saved: false,
    errors: [],
    mailchimpConfigured: mailchimp.isConfigured(),
    audienceId: config.mailchimp.audienceId,
    teachersAudienceId: config.mailchimp.teachersAudienceId,
    testResult: null,
    mastheadPhoto: getSetting('masthead_photo') || null,
    partners: partnersStatus(),
    partnersRefreshed: false,
    storage: { ...storageReport(), tidy: lastTidy() },
    storageTidied: null,
    bannerSaved: false,
    menusSaved: false,
    ...overrides,
  };
}

const EDITABLE = [
  'timezone',
  'monday_reminder_cron',
  'thursday_reminder_cron',
  'friday_generate_cron',
  'auto_reminders',
  'editor_email',
  'newsletter_name',
  'school_name',
  'from_name',
  'reply_to',
  'calendar_url',
  'footer_note',
];

function isValidTimezone(tz) {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

router.get('/settings', requireManager, (req, res) => {
  res.render(
    'settings',
    settingsLocals({ saved: req.query.saved === '1', bannerSaved: req.query.banner === '1', menusSaved: req.query.menus === '1' })
  );
});

// The School menus section: shown or hidden. Hiding keeps the links on the
// Menus page, so switching it back on brings the same buttons back.
router.post('/settings/menus', requireManager, (req, res) => {
  setSetting('menus_visible', req.body.menus_visible === '1' ? '1' : '0');
  res.redirect('/settings?menus=1#school-menus');
});

// The Partner offers section: how many partners per issue, shown or hidden;
// and the "Join Circle" invitation, shown or hidden.
router.post('/settings/partners', requireManager, (req, res) => {
  const n = String(req.body.partners_per_issue || '').trim();
  if (/^\d{1,3}$/.test(n)) setSetting('partners_per_issue', String(Number(n)));
  setSetting('partners_visible', req.body.partners_visible === '1' ? '1' : '0');
  setSetting('circle_join_visible', req.body.circle_join_visible === '1' ? '1' : '0');
  res.redirect('/settings');
});

// Read the Circle feed again now instead of waiting for the next scheduled read.
router.post('/settings/partners/refresh', requireManager, async (req, res, next) => {
  try {
    res.render('settings', settingsLocals({ partnersRefreshed: await refreshPartners() }));
  } catch (err) {
    next(err);
  }
});

// The top banner (an announcement with a registration button): its texts
// and whether it is a preview-only template, in the email, or off.
const TOP_BANNER_FIELDS = { kicker: 80, title: 120, text: 1500, details: 600, button: 40, url: 500, note: 200 };
// The top banner as a separate email (Settings - "Copy as a separate
// email"): the same section with absolute picture links, ready to paste
// into Mailchimp's code editor.
router.get('/settings/top-banner/email.html', requireManager, (req, res) => {
  const { topBannerData } = require('../generate');
  const { renderBannerEmail } = require('../newsletter');
  const { publicBaseUrl } = require('../baseurl');
  const base = publicBaseUrl();
  res.type('html').send(renderBannerEmail(topBannerData(base), { fontBase: base, schoolName: getSetting('school_name') }));
});

router.post('/settings/top-banner', requireManager, (req, res) => {
  const state = ['template', 'on', 'off'].includes(req.body.state) ? req.body.state : 'template';
  setSetting('top_banner_state', state);
  for (const [field, max] of Object.entries(TOP_BANNER_FIELDS)) {
    if (typeof req.body[field] === 'string') setSetting(`top_banner_${field}`, req.body[field].trim().slice(0, max));
  }
  res.redirect('/settings?banner=1#top-banner');
});

// The top banner's cover picture, saved as a JPEG at most 1200px wide (the
// size the storage tidy-up keeps pictures to, so it is never re-encoded). A wide
// picture (a designed header, 4:1) is used whole; anything taller than 16:9
// is cropped to a 16:9 strip around its busiest part, so a portrait photo
// does not tower over the banner. The CDN copy refreshes on the next
// generation. A multipart route, so the CSRF token is checked
// after multer has read the body (see MULTIPART_PATHS in auth.js).
router.post('/settings/top-banner/image', requireManager, (req, res, next) => {
  upload.single('image')(req, res, async (err) => {
    const cleanup = () => removeFiles(req.file ? [req.file.filename] : []);
    const fail = (message) => {
      cleanup();
      res.status(400).render('settings', { ...settingsLocals(), errors: [message] });
    };
    if (err) return fail(err.message);
    if (!csrfOk(req)) {
      cleanup();
      return res.status(403).send('Invalid CSRF token. Go back, reload the page and try again.');
    }
    const old = getSetting('top_banner_image');
    if (req.body.remove === '1') {
      cleanup();
      if (old) removeFiles([old]);
      setSetting('top_banner_image', '');
      setSetting('top_banner_image_mailchimp_url', '');
      return res.redirect('/settings?banner=1#top-banner');
    }
    if (!req.file || !isRealImage(req.file)) return fail('Choose a photo (JPEG, PNG or WebP) for the top banner.');
    try {
      const upright = await sharp(path.join(config.uploadDir, req.file.filename)).rotate().toBuffer();
      const { width, height } = await sharp(upright).metadata();
      const w = Math.min(width, 1200);
      const out = await (height * 16 > width * 9
        ? sharp(upright).resize(w, Math.round((w * 9) / 16), { fit: 'cover', position: sharp.strategy.attention })
        : sharp(upright).resize({ width: w })
      )
        .flatten({ background: '#ffffff' })
        .jpeg({ quality: 84, mozjpeg: true })
        .toBuffer();
      const name = `${crypto.randomBytes(16).toString('hex')}.jpg`;
      fs.writeFileSync(path.join(config.uploadDir, name), out);
      cleanup();
      if (old) removeFiles([old]);
      setSetting('top_banner_image', name);
      setSetting('top_banner_image_mailchimp_url', '');
      res.redirect('/settings?banner=1#top-banner');
    } catch (e) {
      next(e);
    }
  });
});

// The banner's optional picture under the text (say, what participants
// will make): kept whole - never cropped - as a JPEG at most 1200px wide.
// Same rules as the cover otherwise (multipart, CSRF checked after multer).
router.post('/settings/top-banner/photo', requireManager, (req, res, next) => {
  upload.single('photo')(req, res, async (err) => {
    const cleanup = () => removeFiles(req.file ? [req.file.filename] : []);
    const fail = (message) => {
      cleanup();
      res.status(400).render('settings', { ...settingsLocals(), errors: [message] });
    };
    if (err) return fail(err.message);
    if (!csrfOk(req)) {
      cleanup();
      return res.status(403).send('Invalid CSRF token. Go back, reload the page and try again.');
    }
    const old = getSetting('top_banner_photo');
    if (req.body.remove === '1') {
      cleanup();
      if (old) removeFiles([old]);
      setSetting('top_banner_photo', '');
      setSetting('top_banner_photo_mailchimp_url', '');
      return res.redirect('/settings?banner=1#top-banner');
    }
    if (!req.file || !isRealImage(req.file)) return fail('Choose a picture (JPEG, PNG or WebP) to show under the banner text.');
    try {
      const upright = await sharp(path.join(config.uploadDir, req.file.filename)).rotate().toBuffer();
      const { width } = await sharp(upright).metadata();
      const out = await sharp(upright)
        .resize({ width: Math.min(width, 1200) })
        .flatten({ background: '#ffffff' })
        .jpeg({ quality: 84, mozjpeg: true })
        .toBuffer();
      const name = `${crypto.randomBytes(16).toString('hex')}.jpg`;
      fs.writeFileSync(path.join(config.uploadDir, name), out);
      cleanup();
      if (old) removeFiles([old]);
      setSetting('top_banner_photo', name);
      setSetting('top_banner_photo_mailchimp_url', '');
      res.redirect('/settings?banner=1#top-banner');
    } catch (e) {
      next(e);
    }
  });
});

// The storage tidy-up (src/storage.js) now instead of waiting for the night.
router.post('/settings/storage/tidy', requireManager, async (req, res, next) => {
  try {
    const storageTidied = await tidyStorage();
    res.render('settings', settingsLocals({ storageTidied }));
  } catch (err) {
    next(err);
  }
});

// Masthead background image (behind "THE ROAR" in the header). Stored as a
// setting; the CDN copy is re-uploaded on the next generation.
router.post('/settings/masthead-photo', requireManager, (req, res, next) => {
  upload.single('masthead')(req, res, async (err) => {
    const cleanup = () => removeFiles(req.file ? [req.file.filename] : []);
    if (err) {
      cleanup();
      err.status = 400;
      err.expose = true;
      return next(err);
    }
    if (!csrfOk(req)) {
      cleanup();
      return res.status(403).send('Invalid CSRF token. Go back, reload the page and try again.');
    }
    if (!req.file) {
      return res.status(400).render('settings', { ...settingsLocals(), errors: ['Choose an image file to upload.'] });
    }
    if (!isRealImage(req.file)) {
      cleanup();
      return res
        .status(400)
        .render('settings', { ...settingsLocals(), errors: [`"${req.file.originalname}" is not a valid image file.`] });
    }
    await shrinkUpload(req.file.filename);
    const old = getSetting('masthead_photo');
    if (old) removeFiles([old]);
    setSetting('masthead_photo', req.file.filename);
    setSetting('masthead_photo_mailchimp_url', '');
    setSetting('masthead_is_demo', '');
    res.redirect('/settings?saved=1');
  });
});

router.post('/settings/masthead-photo/delete', requireManager, (req, res) => {
  const old = getSetting('masthead_photo');
  if (old) removeFiles([old]);
  setSetting('masthead_photo', '');
  setSetting('masthead_photo_mailchimp_url', '');
  setSetting('masthead_is_demo', '');
  res.redirect('/settings?saved=1');
});

router.post('/settings', requireManager, (req, res) => {
  const errors = [];
  const updates = {};
  for (const key of EDITABLE) {
    if (req.body[key] === undefined) continue;
    updates[key] = String(req.body[key]).trim();
  }
  for (const key of ['monday_reminder_cron', 'thursday_reminder_cron', 'friday_generate_cron']) {
    if (updates[key] !== undefined && !cron.validate(updates[key])) {
      errors.push(`"${updates[key]}" is not a valid cron expression for ${key.replace(/_/g, ' ')}.`);
    }
  }
  if (updates.timezone !== undefined && !isValidTimezone(updates.timezone)) {
    errors.push(`"${updates.timezone}" is not a valid timezone (e.g. Asia/Tbilisi).`);
  }
  if (updates.newsletter_name !== undefined && !updates.newsletter_name) {
    errors.push('Newsletter name is required.');
  }
  if (updates.auto_reminders !== undefined && !['0', '1'].includes(updates.auto_reminders)) {
    errors.push('Automatic reminders must be on or off.');
  }
  if (updates.editor_email !== undefined && updates.editor_email) {
    const bad = updates.editor_email.split(/[\s,;]+/).filter(Boolean).find((e) => !e.includes('@'));
    if (bad) errors.push(`"${bad}" does not look like an email address (separate several with commas).`);
  }
  if (errors.length) {
    return res.status(400).render('settings', settingsLocals({ settings: { ...allSettings(), ...updates }, errors }));
  }
  for (const [key, value] of Object.entries(updates)) setSetting(key, value);
  scheduler.restart();
  res.redirect('/settings?saved=1');
});

router.post('/settings/test-mailchimp', requireManager, async (req, res, next) => {
  try {
    let testResult;
    try {
      const pong = await mailchimp.ping();
      // Also prove that image hosting works: newsletter photos are uploaded
      // to the File Manager so receivers load them from the Mailchimp CDN.
      let fileNote;
      try {
        const url = await mailchimp.testFileManager();
        fileNote = `File Manager upload OK - photos will be hosted on the Mailchimp CDN (${new URL(url).hostname}).`;
      } catch (err) {
        fileNote = `BUT the File Manager upload failed: ${err.message} - images would break in sent emails.`;
      }
      testResult = {
        ok: !fileNote.startsWith('BUT'),
        message: `Mailchimp connection OK (${(pong && pong.health_status) || 'healthy'}). ${fileNote}`,
      };
    } catch (err) {
      testResult = { ok: false, message: err.message };
    }
    res.render('settings', settingsLocals({ testResult }));
  } catch (err) {
    next(err);
  }
});

module.exports = router;
