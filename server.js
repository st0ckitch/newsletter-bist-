const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('./src/config');
const { seedAdmin, db } = require('./src/db');
const { createApp } = require('./src/app');
const { normalizePhoto } = require('./src/uploads');
const scheduler = require('./src/scheduler');

seedAdmin();

// One-time catch-up: photos uploaded before uploads were processed get
// turned upright, downsized and stripped of metadata in the background (never
// cropped). Clearing mailchimp_url makes the next generation push the new
// copies to the CDN.
async function normalizeOldPhotos() {
  const rows = db.prepare('SELECT id, filename FROM photos WHERE normalized = 0').all();
  if (!rows.length) return;
  console.log(`[uploads] Processing ${rows.length} older photo(s)...`);
  for (const row of rows) {
    const newName = await normalizePhoto(row.filename);
    db.prepare(
      "UPDATE photos SET filename = ?, mime = 'image/jpeg', normalized = 1, mailchimp_url = NULL WHERE id = ?"
    ).run(newName, row.id);
  }
  console.log('[uploads] Existing photos normalized.');
}

// One-off, asked for on 26 Nov 2026: the Annual Whole School Parents Survey
// goes in the Spotlight (S) of that week's issue, above Join Circle. Runs
// once - if someone moves the story again by hand, that sticks.
function spotlightParentsSurvey() {
  const { getSetting, setSetting } = require('./src/db');
  const key = 'oneoff_spotlight_2026_11_23';
  if (getSetting(key)) return;
  const rows = db
    .prepare("SELECT id FROM news WHERE week_start = '2026-11-23' AND slot = 'W' AND title LIKE '%parent%survey%'")
    .all();
  if (rows.length === 1) {
    db.prepare("UPDATE news SET slot = 'S', updated_at = datetime('now') WHERE id = ?").run(rows[0].id);
  }
  setSetting(key, rows.length === 1 ? `moved ${rows[0].id}` : `${rows.length} matches`);
  console.log(`[layout] Parents survey: ${rows.length === 1 ? 'moved to the Spotlight' : `not moved (${rows.length} matches)`}.`);
}
spotlightParentsSurvey();

// One-off, asked for on 3 Dec 2026: "Annual Parent Survey Released" (24 Nov,
// running until 11 Dec) is no longer listed under Upcoming Events - the
// survey's deadline has its own event. Runs once.
function removeSurveyReleasedEvent() {
  const { getSetting, setSetting } = require('./src/db');
  const key = 'oneoff_remove_event_2026_11_24';
  if (getSetting(key)) return;
  const rows = db
    .prepare("SELECT id FROM events WHERE event_date = '2026-11-24' AND lower(trim(title)) = 'annual parent survey released'")
    .all();
  if (rows.length === 1) db.prepare('DELETE FROM events WHERE id = ?').run(rows[0].id);
  setSetting(key, rows.length === 1 ? `deleted ${rows[0].id}` : `${rows.length} matches`);
  console.log(`[events] Annual Parent Survey Released: ${rows.length === 1 ? 'removed' : `not removed (${rows.length} matches)`}.`);
}
removeSurveyReleasedEvent();

// One-off, asked for on 10 Dec 2026: the ceramics course photo becomes the top
// banner's cover - copied once into the uploads, so from then on it is an
// ordinary photo (replaced or removed under Settings -> Top banner).
function seedTopBannerCover() {
  const { getSetting, setSetting } = require('./src/db');
  if (getSetting('top_banner_image') || getSetting('oneoff_top_banner_cover')) return;
  const name = `${crypto.randomBytes(16).toString('hex')}.jpg`;
  try {
    fs.copyFileSync(path.join(__dirname, 'assets', 'top-banner', 'ceramics-circle-header.jpg'), path.join(config.uploadDir, name));
    setSetting('top_banner_image', name);
    setSetting('top_banner_image_mailchimp_url', '');
    setSetting('oneoff_top_banner_cover', name);
    console.log('[banner] Ceramics cover photo added to the top banner.');
  } catch (err) {
    console.error('[banner] Cover photo not added:', err.message);
  }
}
seedTopBannerCover();

// One-off, 10 Dec 2026: the cover becomes the BIST x Circle header made for the
// registration form (the masterclass is for Circle members) - in place of
// the studio photo added above, unless someone uploaded their own since.
function bannerCircleHeader() {
  const { getSetting, setSetting } = require('./src/db');
  const key = 'oneoff_banner_circle_header';
  if (getSetting(key)) return;
  const current = getSetting('top_banner_image');
  const seeded = getSetting('oneoff_top_banner_cover');
  if (current && current !== seeded) {
    setSetting(key, 'kept an uploaded cover');
    return;
  }
  const name = `${crypto.randomBytes(16).toString('hex')}.jpg`;
  try {
    fs.copyFileSync(path.join(__dirname, 'assets', 'top-banner', 'ceramics-circle-header.jpg'), path.join(config.uploadDir, name));
    setSetting('top_banner_image', name);
    setSetting('top_banner_image_mailchimp_url', '');
    if (current) fs.rmSync(path.join(config.uploadDir, current), { force: true });
    setSetting(key, name);
    console.log('[banner] Cover is now the BIST x Circle header.');
  } catch (err) {
    console.error('[banner] Circle header not added:', err.message);
  }
}
bannerCircleHeader();

// One-off, 10 Dec 2026: the ceramics course became a masterclass. Top banner
// texts still at the old defaults give way to the new ones (src/db.js); texts
// someone already edited under Settings have "course" swapped. Runs once.
function bannerCourseToMasterclass() {
  const { getSetting, setSetting } = require('./src/db');
  const key = 'oneoff_banner_masterclass';
  if (getSetting(key)) return;
  const oldDefaults = {
    kicker: 'New course · Registration open',
    title: 'Ceramics Course',
    text: '[Two or three sentences about the course will go here - what students will make and learn.]',
    details: 'Dates: [to be confirmed]\nTime: [to be confirmed]\nPlace: [to be confirmed]\nFor: [to be confirmed]',
  };
  let changed = 0;
  for (const [field, old] of Object.entries(oldDefaults)) {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(`top_banner_${field}`);
    if (!row) continue;
    if (row.value.replace(/\r\n/g, '\n') === old) {
      db.prepare('DELETE FROM settings WHERE key = ?').run(`top_banner_${field}`);
      changed += 1;
      continue;
    }
    const next = row.value.replace(/\bCourse\b/g, 'Masterclass').replace(/\bcourse\b/g, 'masterclass');
    if (next !== row.value) {
      setSetting(`top_banner_${field}`, next);
      changed += 1;
    }
  }
  setSetting(key, String(changed));
  console.log(`[banner] Course -> masterclass: ${changed} saved text(s) updated, the rest follow the new defaults.`);
}
bannerCourseToMasterclass();

// One-off, 10 Dec 2026: the masterclass form's published link. A link still
// saved as the old draft-form address follows; any other saved link stays.
function bannerFormLink() {
  const { getSetting, setSetting } = require('./src/db');
  const key = 'oneoff_banner_form_link';
  if (getSetting(key)) return;
  const row = db.prepare("SELECT value FROM settings WHERE key = 'top_banner_url'").get();
  if (row && row.value === 'https://docs.google.com/forms/d/1VbrkT0ZewRRmnE_J-JidEHbC7ddIE_zy1VUNNojvTAQ/viewform') {
    setSetting('top_banner_url', 'https://forms.gle/4LKpq5hNg5bUiDAA8');
  }
  setSetting(key, row ? 'checked saved link' : 'default');
}
bannerFormLink();

// One-off, 10 Dec 2026: the masterclass banner gets its details and says it
// is for Circle members (new defaults in src/db.js). Texts still at the
// previous placeholder defaults give way; anything edited under Settings stays.
function bannerMasterclassDetails() {
  const { getSetting, setSetting } = require('./src/db');
  const key = 'oneoff_banner_circle_details';
  if (getSetting(key)) return;
  const placeholders = {
    kicker: 'New masterclass · Registration open',
    text: '[Two or three sentences about the masterclass will go here - what participants will make and learn.]',
    details: 'Date: [to be confirmed]\nTime: [to be confirmed]\nPlace: [to be confirmed]\nFor: [to be confirmed]',
    note: '[Places are limited - registration closes on ...]',
  };
  const kept = [];
  for (const [field, old] of Object.entries(placeholders)) {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(`top_banner_${field}`);
    if (!row) continue;
    if (row.value.replace(/\r\n/g, '\n') === old) db.prepare('DELETE FROM settings WHERE key = ?').run(`top_banner_${field}`);
    else kept.push(field);
  }
  setSetting(key, kept.length ? `kept ${kept.join(', ')}` : 'done');
  console.log(`[banner] Masterclass details in place${kept.length ? ` (kept edited: ${kept.join(', ')})` : ''}.`);
}
bannerMasterclassDetails();

// One-off, 10 Dec 2026: the masterclass is on Tuesday 15 December at 17:00.
// The date and time replace the "[to be confirmed]" lines (a saved details
// text keeps its other lines; unsaved, the new default in src/db.js shows),
// and the banner goes into the email - the 14 December issue is the last one
// before the masterclass - unless someone switched it off.
function bannerDateTime() {
  const { getSetting, setSetting } = require('./src/db');
  const key = 'oneoff_banner_date_time';
  if (getSetting(key)) return;
  const row = db.prepare("SELECT value FROM settings WHERE key = 'top_banner_details'").get();
  if (row) {
    const next = row.value
      .replace(/^(Dates?:[ \t]*)\[to be confirmed\][ \t]*$/im, (_, label) => `${label}Tuesday, 15 December`)
      .replace(/^(Time:[ \t]*)\[to be confirmed\][ \t]*$/im, (_, label) => `${label}17:00`);
    if (next !== row.value) setSetting('top_banner_details', next);
  }
  if (getSetting('top_banner_state') === 'template') setSetting('top_banner_state', 'on');
  setSetting(key, 'done');
  console.log(`[banner] Masterclass on Tuesday 15 December at 17:00; banner: ${getSetting('top_banner_state')}.`);
}
bannerDateTime();

// One-off, 10 Dec 2026: the masterclass banner takes the invitation text
// written for it ("Dear Parents, ...") and its event details - date, time
// and length, place, who can join, pickup - as the new defaults in
// src/db.js. Asked for explicitly, so it replaces whatever is saved.
function bannerInvitationText() {
  const { getSetting, setSetting } = require('./src/db');
  const key = 'oneoff_banner_invitation_text';
  if (getSetting(key)) return;
  db.prepare("DELETE FROM settings WHERE key IN ('top_banner_text', 'top_banner_details')").run();
  setSetting(key, 'done');
  console.log('[banner] Invitation text and event details in place.');
}
bannerInvitationText();

// One-off, 10 Dec 2026: participants make a plate or 3 New Year ornaments.
// The new default in src/db.js says so; a saved text gets the "3" too.
function bannerThreeOrnaments() {
  const { getSetting, setSetting } = require('./src/db');
  const key = 'oneoff_banner_three_ornaments';
  if (getSetting(key)) return;
  const row = db.prepare("SELECT value FROM settings WHERE key = 'top_banner_text'").get();
  if (row && row.value.includes('plate or New Year ornaments')) {
    setSetting('top_banner_text', row.value.replace('plate or New Year ornaments', 'plate or 3 New Year ornaments'));
  }
  setSetting(key, 'done');
  console.log('[banner] A plate or 3 New Year ornaments.');
}
bannerThreeOrnaments();

// One-off, 10 Dec 2026: the banner's invitation is rewritten - the first
// event of the CIRCLE community, coffee and chocolates (the new default in
// src/db.js). Asked for explicitly, so a saved text gives way; the event
// details stay as they are.
function bannerFirstCircleEvent() {
  const { getSetting, setSetting } = require('./src/db');
  const key = 'oneoff_banner_first_circle_event';
  if (getSetting(key)) return;
  db.prepare("DELETE FROM settings WHERE key = 'top_banner_text'").run();
  setSetting(key, 'done');
  console.log('[banner] Invitation rewritten: the first CIRCLE community event.');
}
bannerFirstCircleEvent();

// One-off, 10 Dec 2026: the house logos lose their empty margins, so the
// crests (which carry the house names) fill their tiles in House Points -
// the tiles no longer repeat the name as text. Each trimmed logo is a new
// file, uploaded to Mailchimp afresh at the next generation.
async function trimHouseLogos() {
  const { getSetting, setSetting } = require('./src/db');
  const { trimLogo } = require('./src/uploads');
  const key = 'oneoff_trim_house_logos';
  if (getSetting(key)) return;
  const rows = db.prepare('SELECT id, logo FROM houses WHERE logo IS NOT NULL').all();
  let trimmed = 0;
  for (const h of rows) {
    const logo = await trimLogo(h.logo);
    if (logo === h.logo) continue;
    db.prepare('UPDATE houses SET logo = ?, logo_mailchimp_url = NULL WHERE id = ?').run(logo, h.id);
    fs.rmSync(path.join(config.uploadDir, h.logo), { force: true });
    trimmed++;
  }
  setSetting(key, `trimmed ${trimmed} of ${rows.length}`);
  console.log(`[houses] Logo margins trimmed: ${trimmed} of ${rows.length}.`);
}
trimHouseLogos().catch((err) => console.error('[houses] Logo trim failed:', err.message));

// One-off, 10 Dec 2026: the sponsors' logos go into the "BIST Christmas
// Market 2026" story (this week's Spotlight) as a full-width strip between
// its text and its photos - a picture that wide is laid out as a strip.
function christmasMarketSponsors() {
  const { getSetting, setSetting } = require('./src/db');
  const key = 'oneoff_christmas_market_sponsors';
  if (getSetting(key)) return;
  const story = db
    .prepare(
      `SELECT id FROM news WHERE title LIKE '%Christmas Market%' AND week_start >= '2026-12-07'
       ORDER BY (slot = 'S') DESC, week_start, id DESC LIMIT 1`
    )
    .get();
  if (!story) {
    setSetting(key, 'story not found');
    console.log('[spotlight] Christmas Market story not found - sponsor strip not added.');
    return;
  }
  const name = `${crypto.randomBytes(16).toString('hex')}.png`;
  try {
    fs.copyFileSync(path.join(__dirname, 'assets', 'spotlight', 'christmas-market-sponsors.png'), path.join(config.uploadDir, name));
    db.prepare('INSERT INTO photos (news_id, filename, original_name, mime, normalized) VALUES (?, ?, ?, ?, 1)').run(
      story.id,
      name,
      'christmas-market-sponsors.png',
      'image/png'
    );
    setSetting(key, `story ${story.id}`);
    console.log(`[spotlight] Sponsor strip added to the Christmas Market story (${story.id}).`);
  } catch (err) {
    console.error('[spotlight] Sponsor strip not added:', err.message);
  }
}
christmasMarketSponsors();

// One-off, 11 Dec 2026: note where the banner's cover lives, for the
// separate masterclass email built from the banner.
function logBannerCover() {
  const { getSetting, setSetting } = require('./src/db');
  const key = 'oneoff_log_banner_cover';
  if (getSetting(key)) return;
  console.log(`[banner] Cover: file ${getSetting('top_banner_image') || '-'}, CDN ${getSetting('top_banner_image_mailchimp_url') || '-'}`);
  setSetting(key, 'done');
}
logBannerCover();

// One-off, 11 Dec 2026: the masterclass invitation opens with two
// sentences on the CIRCLE questionnaire - ceramics was among the most
// popular choices, so the event answers what most parents asked for (the
// new default in src/db.js). Asked for explicitly, so a saved text gives way.
function bannerQuestionnaireIntro() {
  const { getSetting, setSetting } = require('./src/db');
  const key = 'oneoff_banner_questionnaire_intro';
  if (getSetting(key)) return;
  db.prepare("DELETE FROM settings WHERE key = 'top_banner_text'").run();
  setSetting(key, 'done');
  console.log('[banner] Invitation now opens with the CIRCLE questionnaire.');
}
bannerQuestionnaireIntro();

// One-off, 11 Dec 2026: the masterclass banner gets a picture under its
// text - the ornaments and plates participants will make (also kept at a
// fixed address under /email-assets for the separate email).
function bannerWhatYouMake() {
  const { getSetting, setSetting } = require('./src/db');
  const key = 'oneoff_banner_what_you_make';
  if (getSetting(key)) return;
  if (getSetting('top_banner_photo')) {
    setSetting(key, 'kept an uploaded picture');
    return;
  }
  const name = 'ceramics-masterclass-what-you-make.jpg';
  try {
    fs.copyFileSync(path.join(__dirname, 'assets', 'email', name), path.join(config.uploadDir, name));
    setSetting('top_banner_photo', name);
    setSetting('top_banner_photo_mailchimp_url', '');
    setSetting(key, name);
    console.log('[banner] Picture under the text: the ornaments and plates.');
  } catch (err) {
    console.error('[banner] Picture under the text not added:', err.message);
  }
}
bannerWhatYouMake();

// One-off, 16 Dec 2026: Leopards' tile goes from the pale lemon (#F0E928)
// to the BIST gold - Gmail's dark mode on Android turned the lemon tile
// brown. A colour someone picked on the Houses page stays.
function leopardsGold() {
  const { getSetting, setSetting } = require('./src/db');
  const key = 'oneoff_leopards_gold';
  if (getSetting(key)) return;
  const rows = db.prepare("SELECT id, color FROM houses WHERE lower(trim(name)) = 'leopards'").all();
  let changed = 0;
  for (const h of rows) {
    if (String(h.color || '').toUpperCase() !== '#F0E928') continue;
    db.prepare('UPDATE houses SET color = ? WHERE id = ?').run('#F5B921', h.id);
    changed++;
  }
  setSetting(key, `changed ${changed} of ${rows.length}`);
  console.log(`[houses] Leopards gold: ${changed} of ${rows.length} changed${rows.length ? ` (was ${rows.map((h) => h.color).join(', ')})` : ''}.`);
}
leopardsGold();

// One-off, 17 Dec 2026: the ceramics masterclass (15 December) is over, so
// its registration banner leaves the newsletter. Its texts and pictures stay
// in Settings - Top banner ("Copy as a separate email" still works there),
// and news stories - a write-up of the masterclass included - are untouched.
function ceramicsBannerOff() {
  const { getSetting, setSetting } = require('./src/db');
  const key = 'oneoff_ceramics_banner_off';
  if (getSetting(key)) return;
  const was = getSetting('top_banner_state');
  if (was !== 'off') setSetting('top_banner_state', 'off');
  setSetting(key, `was ${was}`);
  console.log(`[banner] Ceramics registration banner switched off (was ${was}); news stories untouched.`);
}
ceramicsBannerOff();

// One-off, 17 Dec 2026: the School menus section is hidden for a while.
// Settings - School menus brings it back; the links stay on the Menus page.
function menusHiddenForNow() {
  const { getSetting, setSetting } = require('./src/db');
  const key = 'oneoff_menus_hidden';
  if (getSetting(key)) return;
  setSetting('menus_visible', '0');
  setSetting(key, 'done');
  console.log('[menus] School menus section hidden from the newsletter (Settings - School menus brings it back).');
}
menusHiddenForNow();

// One-off, 17 Dec 2026 (read-only): which recent stories and events mention
// the ceramics masterclass, so its registration can be taken out of the
// newsletter without touching a write-up of the event.
function logCeramicsContent() {
  const { getSetting, setSetting } = require('./src/db');
  const key = 'oneoff_log_ceramics_content';
  if (getSetting(key)) return;
  const like = "(title LIKE '%eramic%' OR body LIKE '%eramic%' OR title LIKE '%asterclass%' OR body LIKE '%asterclass%')";
  const stories = db
    .prepare(
      `SELECT id, title, section, slot, review_status, included, week_start, body FROM news
       WHERE ${like} AND week_start >= date('now', '-28 days') ORDER BY id`
    )
    .all();
  for (const s of stories) {
    const start = String(s.body || '').replace(/\s+/g, ' ').slice(0, 220);
    console.log(
      `[ceramics] story ${s.id} "${s.title}" week ${s.week_start} ${s.section}/${s.slot} ${s.review_status} included=${s.included}: ${start}`
    );
  }
  const events = db
    .prepare("SELECT id, title, event_date, location FROM events WHERE (title LIKE '%eramic%' OR title LIKE '%asterclass%') AND event_date >= date('now', '-10 days')")
    .all();
  for (const e of events) console.log(`[ceramics] event ${e.id} "${e.title}" ${e.event_date} ${e.location || ''}`);
  console.log(
    `[ceramics] ${stories.length} stories, ${events.length} events; top banner ${getSetting('top_banner_state')}: "${getSetting('top_banner_title')}"`
  );
  setSetting(key, `${stories.length} stories, ${events.length} events`);
}
logCeramicsContent();

const app = createApp();
app.listen(config.port, () => {
  console.log(`[server] Newsletter admin panel running on ${config.appBaseUrl} (port ${config.port})`);
  scheduler.start();
  // Then the storage tidy-up (src/storage.js), which logs where the space goes.
  normalizeOldPhotos()
    .catch((err) => console.error('[uploads] Photo catch-up failed:', err.message))
    .then(() => require('./src/storage').startupTidy())
    // Staff portraits from the school website, the first time only.
    .then(() => require('./src/staff-photos').importOnce());
  require('./src/partners')
    .refreshPartners()
    .catch((err) => console.error('[partners] First read failed:', err.message));
});
