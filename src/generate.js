// Weekly aggregation: collects everything submitted for the week, renders the
// newsletter HTML and creates/updates the draft campaign in Mailchimp.
const fs = require('fs');
const path = require('path');
const { db, getSetting, setSetting, housePointsVisible } = require('./db');
const config = require('./config');
const { publicBaseUrl, isPublicUrl } = require('./baseurl');
const mailchimp = require('./mailchimp');
const { renderNewsletter } = require('./newsletter');
const { uploadSize } = require('./imagesize');
const { refreshPartners, partnersForWeek } = require('./partners');
const { generationWeekStart, generationDay } = require('./appweek');

const { SECTIONS: SECTION_LABELS } = require('./sections');

function collectWeekData(weekStart) {
  const issueDate = generationDay(weekStart); // the day this week's issue is assembled/sent
  // Upcoming events, including multi-day events that are already running.
  const events = db
    .prepare('SELECT * FROM events WHERE event_date >= ? OR (end_date IS NOT NULL AND end_date >= ?) ORDER BY event_date, created_at')
    .all(issueDate, issueDate);
  // A story reaches parents only once the SLT member for its area has
  // checked it AND it has been kept in the issue during layout.
  const news = db
    .prepare("SELECT * FROM news WHERE week_start = ? AND included = 1 AND review_status = 'approved' ORDER BY sort_order, created_at")
    .all(weekStart);
  const photosByNews = {};
  for (const n of news) {
    photosByNews[n.id] = db.prepare('SELECT * FROM photos WHERE news_id = ? ORDER BY id').all(n.id);
  }
  const principalMessage = db.prepare('SELECT * FROM principal_messages WHERE week_start = ?').get(weekStart) || null;
  // Stories that will miss this issue unless someone acts, so the report can
  // name them instead of silently dropping them.
  const awaitingReview = db
    .prepare("SELECT id, title, section FROM news WHERE week_start = ? AND review_status = 'pending' ORDER BY created_at")
    .all(weekStart);
  const menus = db.prepare('SELECT * FROM menus ORDER BY id').all();
  // The houses (each with Primary and Secondary points - the newsletter
  // ranks each standings table itself) and this week's Primary Awards rows.
  const houses = db.prepare('SELECT * FROM houses ORDER BY id').all();
  const housePointsHidden = {
    primary: !housePointsVisible('primary'),
    secondary: !housePointsVisible('secondary'),
  };
  const awards = db.prepare('SELECT * FROM awards WHERE week_start = ? ORDER BY sort_order, id').all(weekStart);
  const subjectRow = db.prepare('SELECT subject FROM email_subjects WHERE week_start = ?').get(weekStart);
  const emailSubject = subjectRow ? subjectRow.subject.trim() : '';
  const topicRow = db.prepare('SELECT title FROM award_topics WHERE week_start = ?').get(weekStart);
  const awardTopic = topicRow ? topicRow.title : '';
  // This week's Circle partners (null until the feed has been read once).
  const partnersHidden = getSetting('partners_visible') === '0';
  const joinCircleHidden = getSetting('circle_join_visible') === '0';
  const menusHidden = getSetting('menus_visible') === '0';
  const partners = partnersForWeek(weekStart, Number(getSetting('partners_per_issue')) || 0);
  return {
    weekStart,
    issueDate,
    events,
    news,
    photosByNews,
    principalMessage,
    awaitingReview,
    menus,
    menusHidden,
    houses,
    housePointsHidden,
    awards,
    awardTopic,
    emailSubject,
    partners,
    partnersHidden,
    joinCircleHidden,
  };
}

function photoPublicUrl(photo, baseUrl = publicBaseUrl()) {
  if (photo.mailchimp_url) return photo.mailchimp_url;
  return `${baseUrl}/uploads/${photo.filename}`;
}

// Push photos that have not been uploaded yet to the Mailchimp File Manager so
// the campaign references CDN-hosted images.
async function ensurePhotosUploaded(photos, warnings) {
  const counts = { already: 0, uploaded: 0, failed: 0 };
  if (!mailchimp.isConfigured()) return counts;
  for (const photo of photos) {
    if (photo.mailchimp_url) {
      counts.already += 1;
      continue;
    }
    try {
      const filePath = path.join(config.uploadDir, photo.filename);
      const buffer = fs.readFileSync(filePath);
      const url = await mailchimp.uploadFile(photo.filename, buffer);
      db.prepare('UPDATE photos SET mailchimp_url = ? WHERE id = ?').run(url, photo.id);
      photo.mailchimp_url = url;
      counts.uploaded += 1;
    } catch (err) {
      counts.failed += 1;
      warnings.push(`Photo "${photo.original_name || photo.filename}" could not be uploaded to Mailchimp: ${err.message}`);
    }
  }
  return counts;
}

// Head-of-grade portraits live on the news row itself; push any that are
// not on the CDN yet, mirroring ensurePhotosUploaded.
async function ensureLeadPhotosUploaded(news, warnings) {
  if (!mailchimp.isConfigured()) return;
  for (const n of news) {
    if (!n.lead_photo || n.lead_photo_mailchimp_url) continue;
    try {
      const buffer = fs.readFileSync(path.join(config.uploadDir, n.lead_photo));
      const url = await mailchimp.uploadFile(n.lead_photo, buffer);
      db.prepare('UPDATE news SET lead_photo_mailchimp_url = ? WHERE id = ?').run(url, n.id);
      n.lead_photo_mailchimp_url = url;
    } catch (err) {
      warnings.push(`The section-head photo on "${n.title}" could not be uploaded to Mailchimp: ${err.message}`);
    }
  }
}

// House crests live on the houses row; push any not on the CDN yet,
// mirroring ensureLeadPhotosUploaded.
async function ensureHouseLogosUploaded(houses, warnings) {
  if (!mailchimp.isConfigured()) return;
  for (const h of houses) {
    if (!h.logo || h.logo_mailchimp_url) continue;
    try {
      const buffer = fs.readFileSync(path.join(config.uploadDir, h.logo));
      const url = await mailchimp.uploadFile(h.logo, buffer);
      db.prepare('UPDATE houses SET logo_mailchimp_url = ? WHERE id = ?').run(url, h.id);
      h.logo_mailchimp_url = url;
    } catch (err) {
      warnings.push(`The logo of house "${h.name}" could not be uploaded to Mailchimp: ${err.message}`);
    }
  }
}

// baseUrl: absolute (config.appBaseUrl) for the Mailchimp draft - email
// clients need full URLs - and '' for the in-panel preview, so preview
// images and fonts resolve relative to the panel itself and work on any
// host even before APP_BASE_URL is configured.
// The top banner's cover photo: its URL (the CDN copy once uploaded) and size.
function topBannerImage(baseUrl) {
  const file = getSetting('top_banner_image');
  if (!file) return { imageUrl: null, imageW: 0, imageH: 0 };
  const size = uploadSize(file);
  return {
    imageUrl: getSetting('top_banner_image_mailchimp_url') || `${baseUrl}/uploads/${file}`,
    imageW: size ? size.w : 0,
    imageH: size ? size.h : 0,
  };
}

// The optional picture under the banner's text: its URL and size.
function topBannerPhoto(baseUrl) {
  const file = getSetting('top_banner_photo');
  if (!file) return { photoUrl: null, photoW: 0, photoH: 0 };
  const size = uploadSize(file);
  return {
    photoUrl: getSetting('top_banner_photo_mailchimp_url') || `${baseUrl}/uploads/${file}`,
    photoW: size ? size.w : 0,
    photoH: size ? size.h : 0,
  };
}

// Everything the top banner shows, from Settings.
function topBannerData(baseUrl = publicBaseUrl()) {
  return {
    ...topBannerImage(baseUrl),
    ...topBannerPhoto(baseUrl),
    state: getSetting('top_banner_state'),
    kicker: getSetting('top_banner_kicker'),
    title: getSetting('top_banner_title'),
    text: getSetting('top_banner_text'),
    details: getSetting('top_banner_details'),
    button: getSetting('top_banner_button'),
    url: getSetting('top_banner_url'),
    note: getSetting('top_banner_note'),
  };
}

function buildRenderData(data, { placeholders = false, editable = false, csrf = '', baseUrl = publicBaseUrl() } = {}) {
  const articles = data.news.map((n) => ({
    id: n.id,
    title: n.title,
    body: n.body,
    slot: n.slot,
    sectionLabel: SECTION_LABELS[n.section] || '',
    leadPhotoUrl: n.lead_photo ? n.lead_photo_mailchimp_url || `${baseUrl}/uploads/${n.lead_photo}` : null,
    // w/h: the photo's real size - the layout follows each photo's shape.
    photos: (data.photosByNews[n.id] || []).map((p) => ({
      id: p.id,
      url: photoPublicUrl(p, baseUrl),
      ...uploadSize(p.filename),
    })),
  }));

  const mastheadPhoto = getSetting('masthead_photo');
  return {
    newsletterName: getSetting('newsletter_name'),
    schoolName: getSetting('school_name'),
    mastheadUrl: mastheadPhoto
      ? getSetting('masthead_photo_mailchimp_url') || `${baseUrl}/uploads/${mastheadPhoto}`
      : null,
    issueDate: data.issueDate,
    quote:
      data.principalMessage && data.principalMessage.quote
        ? { text: data.principalMessage.quote, author: data.principalMessage.quote_author, weekStart: data.weekStart }
        : null,
    menus: data.menus || [],
    menusHidden: Boolean(data.menusHidden),
    houses: (data.houses || []).map((h) => {
      const size = h.logo ? uploadSize(h.logo) : null;
      return {
        ...h,
        logoUrl: h.logo ? h.logo_mailchimp_url || `${baseUrl}/uploads/${h.logo}` : null,
        logoW: size ? size.w : 0,
        logoH: size ? size.h : 0,
      };
    }),
    housePointsHidden: data.housePointsHidden || {},
    partners: data.partners || null,
    partnersHidden: Boolean(data.partnersHidden),
    joinCircleHidden: Boolean(data.joinCircleHidden),
    awards: data.awards || [],
    awardTopic: data.awardTopic || '',
    // In the email when switched on; as a template, only in the preview
    // with section highlights.
    topBanner: topBannerData(baseUrl),
    events: data.events,
    principalMessage: data.principalMessage
      ? {
          body: data.principalMessage.body,
          weekStart: data.weekStart,
          photoUrl: data.principalMessage.photo
            ? data.principalMessage.photo_mailchimp_url || `${baseUrl}/uploads/${data.principalMessage.photo}`
            : null,
        }
      : null,
    articles,
    footerNote: getSetting('footer_note'),
    calendarUrl: getSetting('calendar_url'),
    fontBase: baseUrl,
    placeholders,
    editable,
    csrf,
  };
}

// Generates the issue for the given week (defaults to the current week):
// renders HTML, creates or updates the Mailchimp draft campaign, and records
// the result in the issues table. Never sends the campaign - staff review the
// draft in Mailchimp and press send themselves.
async function generateIssue({ weekStart, trigger = 'manual' } = {}) {
  weekStart = weekStart || generationWeekStart();
  const warnings = [];
  // Step-by-step diagnostic shown on the generation report page, so it is
  // obvious whether the draft really landed in Mailchimp and why not if it
  // did not.
  const steps = [];
  const step = (ok, label, detail) => steps.push({ ok, label, detail: detail || null });
  // The latest Circle partner offers go into the draft; if the Circle API
  // cannot be reached, the last copy read is used instead.
  const feed = await refreshPartners();
  const data = collectWeekData(weekStart);
  if (feed.error !== 'not configured') {
    step(
      Boolean(data.partners),
      'Circle partner offers',
      data.partners
        ? `${data.partners.list.length} of ${data.partners.total} partners this issue${feed.ok ? '' : ` (the Circle API could not be read - ${feed.error} - so the last copy was used)`}${data.partnersHidden ? ' - but the section is hidden in Settings' : ''}`
        : `None yet: ${feed.error || 'the Circle feed has not been read'}.`
    );
  }

  if (!data.principalMessage) warnings.push("No principal's message was submitted this week.");
  if (data.news.length === 0) warnings.push('No news articles were submitted this week.');
  if (data.events.length === 0) warnings.push('There are no upcoming events on or after the issue date.');

  step(
    true,
    'Content collected',
    `${data.news.length} article(s), ${data.events.length} upcoming event(s), principal's message ${
      data.principalMessage ? 'present' : 'MISSING'
    }, week of ${weekStart}`
  );
  if (data.awaitingReview.length) {
    const list = data.awaitingReview
      .map((n) => `"${n.title}" (${SECTION_LABELS[n.section] || n.section})`)
      .join(', ');
    warnings.push(
      `${data.awaitingReview.length} story/stories are still waiting for their SLT check and were left out: ${list}`
    );
    step(false, 'SLT check on submitted stories', `${data.awaitingReview.length} still awaiting a decision - left out of this issue: ${list}`);
  } else {
    step(true, 'SLT check on submitted stories', 'every story for this week has been checked');
  }
  step(
    mailchimp.isConfigured(),
    'Mailchimp API key',
    mailchimp.isConfigured()
      ? `configured (server "${config.mailchimp.serverPrefix}")`
      : 'MAILCHIMP_API_KEY / MAILCHIMP_SERVER_PREFIX missing in .env'
  );
  step(
    Boolean(config.mailchimp.audienceId),
    'Parents audience ID',
    config.mailchimp.audienceId || 'MAILCHIMP_AUDIENCE_ID missing in .env - run: npm run mailchimp:setup'
  );
  // Email clients need absolute URLs for the webfonts and for any photo that
  // is not on the Mailchimp CDN - a localhost base means those break in the
  // sent email.
  const resolvedBase = publicBaseUrl();
  const basePublic = isPublicUrl(resolvedBase);
  step(
    basePublic,
    'Public app URL (APP_BASE_URL)',
    basePublic
      ? resolvedBase
      : `${resolvedBase} - not reachable from the internet. Set APP_BASE_URL to your public URL (e.g. https://newsletter.bist.ge) so fonts and photos load in the email.`
  );
  if (mailchimp.isConfigured()) {
    try {
      const pong = await mailchimp.ping();
      step(true, 'Mailchimp API connection', `reachable (${(pong && pong.health_status) || 'healthy'})`);
    } catch (err) {
      step(false, 'Mailchimp API connection', err.message);
    }
  }

  const allPhotos = Object.values(data.photosByNews).flat();
  const photoCounts = await ensurePhotosUploaded(allPhotos, warnings);
  await ensureLeadPhotosUploaded(data.news, warnings);
  await ensureHouseLogosUploaded(data.houses, warnings);
  if (allPhotos.length || (data.principalMessage && data.principalMessage.photo)) {
    step(
      photoCounts.failed === 0,
      'Photos on the Mailchimp CDN',
      mailchimp.isConfigured()
        ? `${photoCounts.uploaded} uploaded now, ${photoCounts.already} already hosted, ${photoCounts.failed} failed (of ${allPhotos.length})`
        : 'skipped - Mailchimp not configured, photos will use local links'
    );
  }

  // The principal's portrait moves to the Mailchimp CDN the same way.
  const pm = data.principalMessage;
  if (mailchimp.isConfigured() && pm && pm.photo && !pm.photo_mailchimp_url) {
    try {
      const buffer = fs.readFileSync(path.join(config.uploadDir, pm.photo));
      const url = await mailchimp.uploadFile(pm.photo, buffer);
      db.prepare('UPDATE principal_messages SET photo_mailchimp_url = ? WHERE id = ?').run(url, pm.id);
      pm.photo_mailchimp_url = url;
    } catch (err) {
      warnings.push(`The principal's photo could not be uploaded to Mailchimp: ${err.message}`);
    }
  }
  // The masthead background image is CDN-hosted the same way.
  const mastheadPhoto = getSetting('masthead_photo');
  if (mailchimp.isConfigured() && mastheadPhoto && !getSetting('masthead_photo_mailchimp_url')) {
    try {
      const buffer = fs.readFileSync(path.join(config.uploadDir, mastheadPhoto));
      const url = await mailchimp.uploadFile(mastheadPhoto, buffer);
      setSetting('masthead_photo_mailchimp_url', url);
    } catch (err) {
      warnings.push(`The masthead background image could not be uploaded to Mailchimp: ${err.message}`);
    }
  }
  // The banner's pictures - its cover and the one under the text.
  for (const [key, what] of [
    ['top_banner_image', 'cover'],
    ['top_banner_photo', 'picture'],
  ]) {
    const file = getSetting(key);
    if (!mailchimp.isConfigured() || !file || getSetting('top_banner_state') !== 'on' || getSetting(`${key}_mailchimp_url`)) continue;
    try {
      const buffer = fs.readFileSync(path.join(config.uploadDir, file));
      setSetting(`${key}_mailchimp_url`, await mailchimp.uploadFile(file, buffer));
    } catch (err) {
      warnings.push(`The top banner ${what} could not be uploaded to Mailchimp: ${err.message}`);
    }
  }

  const localPhotos = allPhotos.filter((p) => !p.mailchimp_url);
  if (localPhotos.length && mailchimp.isConfigured()) {
    warnings.push(
      `${localPhotos.length} photo(s) are not on the Mailchimp CDN; the draft links to ${publicBaseUrl()}/uploads/… ` +
        'which must be publicly reachable for parents to see them.'
    );
  }

  const html = renderNewsletter(buildRenderData(data));

  // Gmail cuts off an email whose HTML is over about 102 KB ("View entire
  // message"), and Mailchimp adds a few KB of its own, so an issue should
  // stay under 90 KB.
  const sizeKb = Math.round(Buffer.byteLength(html, 'utf8') / 1024);
  step(
    sizeKb <= 90,
    'Small enough for Gmail',
    sizeKb <= 90
      ? `${sizeKb} KB - Gmail shows the whole email`
      : `${sizeKb} KB - Gmail cuts off emails over about 102 KB (Mailchimp adds a few more), so parents would have to click "View entire message". Show fewer partners per issue (Settings) or shorten the longest stories.`
  );

  // Every image in the sent email should live on the Mailchimp CDN - a
  // self-hosted straggler (a failed upload) renders differently across email
  // clients and can show as a blocked/downloadable file instead of a photo.
  // Regenerating retries the uploads, so surface leftovers loudly.
  if (mailchimp.isConfigured()) {
    const selfHosted = (html.match(/src="[^"]*\/uploads\//g) || []).length;
    step(
      selfHosted === 0,
      'All images on the Mailchimp CDN',
      selfHosted === 0
        ? 'every image in the draft is CDN-hosted'
        : `${selfHosted} image(s) still link to ${publicBaseUrl()}/uploads/… - the upload failed (see warnings). Generate the draft again to retry.`
    );
  }

  let campaignId = null;
  let campaignWebUrl = null;
  let status = 'local_only';

  // The newsletter's name stays a static prefix on every subject; the
  // optional weekly line only replaces the generic tail. The subject is
  // chosen either way, so the report can nudge even without Mailchimp.
  const subject = data.emailSubject
    ? `${getSetting('newsletter_name')} - ${data.emailSubject}`
    : `${getSetting('newsletter_name')} - ${getSetting('school_name')} Weekly Newsletter`;
  step(
    Boolean(data.emailSubject),
    'Catchy email subject set',
    data.emailSubject
      ? `"${subject}"`
      : `using the default "${subject}" - SLT or the principal can write this week's subject on the Preview page to lift the open rate`
  );

  if (!mailchimp.isConfigured()) {
    warnings.push('Mailchimp is not configured - the draft was saved locally but no Mailchimp campaign was created.');
    step(false, 'Draft campaign in Mailchimp', 'NOT created - Mailchimp is not configured');
  } else if (!config.mailchimp.audienceId) {
    warnings.push('MAILCHIMP_AUDIENCE_ID is not set - no Mailchimp campaign was created.');
    step(false, 'Draft campaign in Mailchimp', 'NOT created - MAILCHIMP_AUDIENCE_ID is not set');
  } else {
    const title = `${getSetting('newsletter_name')} ${data.issueDate}`;
    const existing = db
      .prepare('SELECT * FROM issues WHERE week_start = ? AND campaign_id IS NOT NULL ORDER BY id DESC')
      .get(weekStart);
    try {
      if (existing) {
        // Re-generation: try to refresh the existing draft in place.
        try {
          await mailchimp.setCampaignContent(existing.campaign_id, html);
          // The subject may have been set/changed since the draft was made.
          await mailchimp.updateCampaignSubject(existing.campaign_id, subject);
          campaignId = existing.campaign_id;
          campaignWebUrl = existing.campaign_web_url;
        } catch (err) {
          warnings.push(`Existing draft could not be updated (${err.message}); a new draft was created instead.`);
        }
      }
      if (!campaignId) {
        const campaign = await mailchimp.createCampaign({
          listId: config.mailchimp.audienceId,
          subject,
          title,
          fromName: getSetting('from_name'),
          replyTo: getSetting('reply_to') || 'office@bist.ge',
        });
        await mailchimp.setCampaignContent(campaign.id, html);
        campaignId = campaign.id;
        campaignWebUrl = mailchimp.campaignEditUrl(campaign);
      }
      status = 'draft_created';
      step(
        true,
        'Draft campaign in Mailchimp',
        `${existing && campaignId === existing.campaign_id ? 'existing draft updated' : 'created'} (campaign id ${campaignId}) - review and send it from Mailchimp`
      );
    } catch (err) {
      warnings.push(`Mailchimp draft creation failed: ${err.message}`);
      step(false, 'Draft campaign in Mailchimp', `FAILED - ${err.message}`);
    }
  }

  const existingRow = db.prepare('SELECT id FROM issues WHERE week_start = ?').get(weekStart);
  if (existingRow) {
    // A rebuilt issue is a different letter: any earlier approval no longer
    // covers it, so the principal proof-reads the new version.
    db.prepare(
      `UPDATE issues SET generated_at = datetime('now'), campaign_id = COALESCE(?, campaign_id),
       campaign_web_url = COALESCE(?, campaign_web_url), html = ?, status = ?, warnings = ?,
       approved_by = NULL, approved_at = NULL WHERE id = ?`
    ).run(campaignId, campaignWebUrl, html, status, JSON.stringify(warnings), existingRow.id);
  } else {
    db.prepare(
      'INSERT INTO issues (week_start, campaign_id, campaign_web_url, html, status, warnings) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(weekStart, campaignId, campaignWebUrl, html, status, JSON.stringify(warnings));
  }

  step(
    false,
    "Principal's approval to send",
    'not yet given - the draft waits in Mailchimp until the principal has proof-read it and pressed Approve on the Issues page'
  );

  console.log(
    `[generate] Issue for week ${weekStart} generated (${trigger}); status=${status}` +
      (warnings.length ? `; warnings: ${warnings.join(' | ')}` : '')
  );
  return {
    weekStart,
    issueDate: data.issueDate,
    html,
    status,
    campaignId,
    campaignWebUrl,
    warnings,
    steps,
    awaitingReview: data.awaitingReview,
  };
}

module.exports = { generateIssue, collectWeekData, buildRenderData, topBannerData, SECTION_LABELS };
