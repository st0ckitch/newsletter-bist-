// Renders the weekly newsletter as email-safe HTML (tables + inline styles).
// The layout mirrors the school's original three-page issue of The Roar,
// rebuilt in the BIST navy/gold design language:
//   A  masthead ("THE ROAR" + "Newsletter by …") and the quote banner
//   B  Upcoming Events table - left column
//   C  Principal's Message - right column
//   D/F/H and E/G/I - admin-assigned article slots in the left and right
//   columns, each article under a colored header bar with its photos
//   Footer - staff directory grid + branding.
const { formatIssueDate } = require('./week');
const { LEFT_SLOTS, RIGHT_SLOTS, CONTENT_SLOTS, WIDE_SLOTS, DEFAULT_SLOT, MAX_ARTICLE_WORDS } = require('./slots');

// Palette matched to the school's letter template: deep navy #0d1b3e with a
// royal-navy companion, bright gold #f5b921 accents (#b08409 for gold text on
// light backgrounds), white sheet on a cool grey page, slate body text.
const NAVY = '#1d3061';
const NAVY_DEEP = '#0d1b3e';
const GOLD = '#f5b921';
const GOLD_DEEP = '#b08409';
const GOLD_SOFT = '#dfe4ee'; // light text on navy
const IVORY = '#ffffff'; // the sheet
const PAGE_BG = '#eceef2'; // behind the sheet
const INK = '#3a4258';
const MUTED = '#6b7280';
const CARD_BORDER = '#d8dce4';
const BAR_COLORS = ['#0d1b3e', '#1d3061', '#b08409', '#3a4258'];

// FiraGO (OFL) - Fira with full Georgian support. Heavy carries titles,
// Light carries running text; email clients without webfont support fall
// back to the system sans stack.
// ('Fira Sans' is left out: it is the same face without Georgian, and hardly
// ever installed - every email repeats this list a hundred times or more.)
const FIRAGO = "'FiraGO', 'Segoe UI', Helvetica, Arial, sans-serif";
const SERIF = FIRAGO; // display/title role - used with font-weight:800
const SANS = FIRAGO; // text role - used with font-weight:300

const FONT_WEIGHTS = [
  ['Light', 300],
  ['Regular', 400],
  ['SemiBold', 600],
  ['Heavy', 800],
];

// @font-face block for the newsletter/reminder <head>. The URLs must be
// publicly reachable for the fonts to load in email clients that support
// webfonts (Apple Mail etc.); everything else falls back gracefully.
function fontFaceCss(base) {
  return FONT_WEIGHTS.map(
    ([name, weight]) =>
      `@font-face{font-family:'FiraGO';font-style:normal;font-weight:${weight};font-display:swap;src:url('${base}/fonts/FiraGO-${name}.woff2') format('woff2');}`
  ).join('\n');
}

// Column geometry: 680px sheet, 14px outer padding, 16px gutter.
const COL_W = 318;
const CARD_TEXT_W = COL_W - 2 - 28; // 1px borders + 14px card padding => 288
const PHOTO_GAP = 8; // between two photos in a row
const PAIR_W = Math.floor((CARD_TEXT_W - PHOTO_GAP) / 2); // two same-shape photos side by side => 140
// Full-width band articles (W/X/Y) span both columns plus the gutter, so
// their photos get the wider rows.
const FULL_W = COL_W * 2 + 16; // both columns + gutter => 652
const FULL_CARD_TEXT_W = FULL_W - 2 - 28; // => 622

// Responsive rules for phones (<=640px): the two columns stack into one,
// photo rows stretch to the full screen width (a lone photo stays at most
// 400px tall, so portrait shots don't fill the whole screen), running text
// steps up a size and the masthead/footer reflow. Desktop and tablet keep
// the fixed two-column sheet; Outlook ignores media queries and always gets
// the desktop layout.
const MOBILE_CSS = `
  @media only screen and (max-width: 640px) {
    .sheet { width: 100% !important; }
    .col { display: block !important; width: 100% !important; }
    .gutter { display: none !important; }
    .mast-pad { padding: 20px 18px 18px 18px !important; }
    .mast-cell { display: block !important; width: 100% !important; }
    .mast-title { font-size: 34px !important; letter-spacing: 3px !important; }
    .mast-side { display: block !important; width: 100% !important; text-align: left !important; padding: 12px 0 0 0 !important; }
    .quote-pad { padding: 24px 18px 22px 18px !important; }
    .wrap-pad { padding: 14px 10px 2px 10px !important; }
    .atext p { font-size: 16px !important; line-height: 1.7 !important; }
    .ph-row { width: 100% !important; }
    .ph-one { width: auto !important; max-width: 100% !important; max-height: 400px !important; }
    .mob-principal { display: block !important; max-height: none !important; overflow: visible !important; }
    .desk-principal { display: none !important; }
    .dir-table, .dir-table tbody, .dir-table tr { display: block !important; width: 100% !important; }
    .dir-cell { display: block !important; width: 100% !important; text-align: center !important; padding: 5px 0 !important; }
    .dir-fill { display: none !important; }
    .foot-pad { padding: 22px 16px 20px 16px !important; }
    .hp-table, .hp-body, .hp-row { display: block !important; width: 100% !important; }
    .hp-cell { display: block !important; width: 100% !important; box-sizing: border-box !important; padding: 0 0 8px 0 !important; }
    .hp-fill { display: none !important; }
    .tb-table, .tb-body, .tb-row { display: block !important; width: 100% !important; }
    .tb-cell { display: block !important; width: 100% !important; box-sizing: border-box !important; }
    .tb-fill { display: none !important; }
    .awards-table th, .awards-table td { padding: 7px 6px !important; font-size: 11px !important; }
    .pt-table, .pt-body { display: block !important; width: 100% !important; }
    .pt-row { display: inline !important; }
    .pt-cell { display: inline-block !important; width: 32% !important; box-sizing: border-box !important; vertical-align: top !important; }
    .pt-fill { display: none !important; }
    .pt-two .pt-cell { width: 48% !important; }
  }`;

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Hyperlinks in plain text: "[link text](https://url)" and bare
// http(s):// URLs become styled anchors. Runs on already-escaped text (so
// user HTML stays inert) and only ever links http/https URLs.
function anchorHtml(url, label) {
  return `<a href="${url}" style="color:${GOLD_DEEP}; font-weight:600; text-decoration:underline;">${label}</a>`;
}

// A raw pasted URL reads as three lines of token soup in the email, so a
// bare link shows a short friendly label instead of its address. Writers
// who want their own wording use [their words](url).
function linkLabel(href) {
  let host;
  let pathname;
  try {
    const u = new URL(href.replace(/&amp;/g, '&'));
    host = u.hostname.replace(/^www\./, '');
    pathname = u.pathname;
  } catch {
    return href;
  }
  if (host === 'forms.gle' || (host === 'docs.google.com' && pathname.startsWith('/forms'))) return 'Open the form';
  if (host === 'docs.google.com' && pathname.startsWith('/document')) return 'Open in Google Docs';
  if (host === 'docs.google.com' && pathname.startsWith('/spreadsheets')) return 'Open in Google Sheets';
  if (host === 'docs.google.com' && pathname.startsWith('/presentation')) return 'Open in Google Slides';
  if (host === 'drive.google.com' || host === 'docs.google.com') return 'Open in Google Drive';
  if (host === 'youtube.com' || host === 'youtu.be') return 'Watch on YouTube';
  return host;
}

// A pasted URL almost always refers to words already in the sentence -
// "please complete this form", "see the attached guide". When such a phrase
// appears shortly before a bare URL, the link moves INTO those words and the
// raw address disappears from the text. Works by rewriting to the same
// [words](url) notation writers can type by hand; when no phrase is found
// the URL falls back to linkify's short service label.
const LINK_PHRASE_RE = new RegExp(
  '(?:(?:the|this|that|these|a|an|our|your)\\s+)?' +
    '(?:(?:attached|following|linked|online|short|google|registration|order|booking|consent|sign-?up)\\s+){0,2}' +
    '(?:guidelines|guide|form|survey|questionnaire|link|page|document|letter|menu|flyer|poster|booklet|leaflet|brochure|presentation|slides|video|recording|album|photos|pictures|gallery|calendar|schedule|timetable|handbook|policy|invitation)\\b' +
    '|\\bhere\\b',
  'gi'
);
const BARE_URL_RE = /https?:\/\/[^\s<]+|\b(?:www\.|drive\.google\.com\/|docs\.google\.com\/|forms\.gle\/)[^\s<]+/g;

function bindBareLinks(escaped) {
  let out = '';
  let cursor = 0;
  let lastUrlEnd = 0;
  let m;
  BARE_URL_RE.lastIndex = 0;
  while ((m = BARE_URL_RE.exec(escaped))) {
    const urlStart = m.index;
    const raw = m[0];
    const urlEnd = urlStart + raw.length;
    if (escaped.slice(urlStart - 2, urlStart) === '](') {
      lastUrlEnd = urlEnd;
      continue; // already [words](url)
    }
    // Same trimming linkify applies: sentence punctuation and a closing
    // bracket belong to the text, not the address.
    let url = raw.replace(/[.,;:!?]+$/, '');
    if (url.endsWith(')') && !url.includes('(')) url = url.slice(0, -1).replace(/[.,;:!?]+$/, '');
    const href = /^https?:\/\//.test(url) ? url : `https://${url}`;
    // Look for the phrase within the sentence or two before the URL (never
    // inside an earlier URL, whose slug can contain words like "forms").
    const windowStart = Math.max(cursor, lastUrlEnd, urlStart - 250);
    lastUrlEnd = urlEnd;
    const win = escaped.slice(windowStart, urlStart);
    let phrase = null;
    let pm;
    LINK_PHRASE_RE.lastIndex = 0;
    while ((pm = LINK_PHRASE_RE.exec(win))) phrase = pm; // nearest to the URL wins
    if (!phrase) continue;
    const pStart = windowStart + phrase.index;
    const pEnd = pStart + phrase[0].length;
    // Text between the phrase and the URL survives; only trailing whitespace
    // and a separator glued to the URL ("form: <url>") go with the address.
    const between = escaped.slice(pEnd, urlStart).replace(/\s+$/, '').replace(/[:\-–—]$/, '');
    out += escaped.slice(cursor, pStart) + `[${phrase[0]}](${href})` + between;
    cursor = urlStart + url.length; // sentence punctuation after the URL stays
  }
  return out + escaped.slice(cursor);
}

function linkify(escaped) {
  return escaped.replace(
    /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<]+|\b(?:www\.|drive\.google\.com\/|docs\.google\.com\/|forms\.gle\/)[^\s<]+)/g,
    (match, label, url, bare) => {
      if (bare) {
        // Trailing punctuation belongs to the sentence, not the URL - and so
        // does a closing bracket, as in "(see https://...)".
        let trimmed = bare.replace(/[.,;:!?]+$/, '');
        if (trimmed.endsWith(')') && !trimmed.includes('(')) trimmed = trimmed.slice(0, -1).replace(/[.,;:!?]+$/, '');
        const href = /^https?:\/\//.test(trimmed) ? trimmed : `https://${trimmed}`;
        return anchorHtml(href, `${linkLabel(href)}&nbsp;&rsaquo;`) + bare.slice(trimmed.length);
      }
      return anchorHtml(url, label);
    }
  );
}

// Plain text -> paragraphs. Blank line separates paragraphs, single newline = <br>.
function textToHtml(text, color = INK, size = 15, leadHtml = '') {
  // leadHtml (a floated portrait) is injected INSIDE the first paragraph:
  // Outlook's Word engine only wraps text around a floated image that lives
  // in the same block - an image before a following <div>/<p> gets the text
  // pushed below it there.
  return bindBareLinks(escapeHtml(text))
    .split(/\r?\n\s*\r?\n/)
    .filter((p) => p.trim() !== '')
    .map(
      (p, i) =>
        `<p style="margin:0 0 12px 0; line-height:1.65; font-size:${size}px; font-weight:300; font-family:${SANS}; color:${color};">${
          i === 0 ? leadHtml : ''
        }${linkify(p).replace(/\r?\n/g, '<br>')}</p>`
    )
    .join('');
}

function monthLabel(dateStr) {
  const [y, m] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' });
}

function dayParts(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return {
    num: d,
    weekday: dt.toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' }).toUpperCase(),
  };
}

function goldDivider(width = 42, align = 'left') {
  return `<table role="presentation" cellpadding="0" cellspacing="0" align="${align}" style="margin:${
    align === 'center' ? '0 auto' : '0'
  };"><tr><td width="${width}" height="3" style="background:${GOLD}; font-size:0; line-height:0;">&nbsp;</td></tr></table>`;
}

function columnHeading(kicker, title, rightHtml = '') {
  return `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
    <tr>
      <td valign="bottom">
        <p style="margin:0 0 4px 0; font-family:${SANS}; font-size:10px; font-weight:600; letter-spacing:3px; color:${GOLD_DEEP};">${escapeHtml(
    kicker.toUpperCase()
  )}</p>
        <h2 style="margin:0 0 8px 0; font-family:${SERIF}; font-size:22px; font-weight:800; line-height:1.2; color:${NAVY};">${escapeHtml(
    title
  )}</h2>
        ${goldDivider()}
      </td>
      ${rightHtml ? `<td align="right" valign="bottom" style="padding-bottom:10px;">${rightHtml}</td>` : ''}
    </tr>
  </table>`;
}

/* ---------- Top banner: an announcement with a registration button ---------- */

// Right under the calendar and the principal's message, just above the Join
// Circle invitation: a course or event announcement with its cover photo
// across the top, then the title, a few sentences, the key facts
// as small cards and a button to the registration form. Festive pastel
// colours that sit with a warm photo - cream, pine green, cranberry, soft
// gold. While its state is 'template' it shows only in the preview with
// section highlights (labelled, like the empty-section boxes), so a
// half-written banner never reaches parents.
const NY_PINE = '#2f5d50';
const NY_PINE_DEEP = '#23413a';
const NY_BERRY = '#b4495a';
const NY_GOLD = '#d4b06a';
const NY_CREAM = '#fbf7f1';
const NY_MINT = '#eef5f0';
const NY_MINT_LINE = '#d9e7de';
const NY_LINE = '#e6dccd';
const BANNER_W = FULL_W - 2; // inside the 1px border
const BANNER_TEXT_W = BANNER_W - 48; // 20px card padding + 4px text inset, each side

function renderTopBanner(banner, placeholders) {
  if (!banner || banner.state === 'off' || !banner.title) return '';
  const template = banner.state !== 'on';
  if (template && !placeholders) return '';
  const url = /^https?:\/\/\S+$/i.test(banner.url || '') ? banner.url : '';
  const facts = String(banner.details || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 6)
    .map((line) => {
      const at = line.indexOf(':');
      return at > 0 ? { label: line.slice(0, at).trim(), value: line.slice(at + 1).trim() } : { label: '', value: line };
    });
  // Two cards to a row; an odd last card takes the whole row.
  const fact = (f, full) => `
          <td class="tb-cell"${full ? ' colspan="2" width="100%"' : ' width="50%"'} valign="top" style="padding:0 4px 8px 4px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${NY_MINT}" style="border-collapse:separate; background:${NY_MINT}; border:1px solid ${NY_MINT_LINE}; border-radius:10px;">
              <tr><td style="padding:10px 14px;">
                ${f.label ? `<p style="margin:0 0 3px 0; font-family:${SANS}; font-size:10px; font-weight:800; letter-spacing:2px; color:${NY_BERRY};">${escapeHtml(f.label.toUpperCase())}</p>` : ''}
                <p style="margin:0; font-family:${SANS}; font-size:14px; font-weight:600; line-height:1.35; color:${NY_PINE_DEEP};">${escapeHtml(f.value)}</p>
              </td></tr>
            </table>
          </td>`;
  let factRows = '';
  for (let i = 0; i < facts.length; i += 2) {
    factRows += `<tr class="tb-row">${facts[i + 1] ? fact(facts[i]) + fact(facts[i + 1]) : fact(facts[i], true)}</tr>`;
  }
  const button = url
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:separate; margin:6px 0 0 0;">
          <tr><td bgcolor="${NY_PINE}" style="background:${NY_PINE}; border-radius:999px; padding:12px 28px;">
            <a href="${escapeHtml(url)}" target="_blank" style="font-family:${SANS}; font-size:15px; font-weight:800; color:#ffffff; text-decoration:none;">${escapeHtml(
        banner.button || 'Register now'
      )} &rsaquo;</a>
          </td></tr>
        </table>`
    : '';
  const cover = banner.imageUrl
    ? (() => {
        const h = banner.imageW > 0 && banner.imageH > 0 ? Math.round((BANNER_W * banner.imageH) / banner.imageW) : 0;
        return `
      <tr>
        <td style="padding:0; font-size:0; line-height:0;">
          <img src="${escapeHtml(banner.imageUrl)}" alt="" width="${BANNER_W}"${h ? ` height="${h}"` : ''} style="display:block; width:100%; height:auto; border:0; border-radius:13px 13px 0 0;">
        </td>
      </tr>`;
      })()
    : '';
  // The optional picture under the text, full width, never cropped.
  const photo = banner.photoUrl
    ? (() => {
        const h = banner.photoW > 0 && banner.photoH > 0 ? Math.round((BANNER_TEXT_W * banner.photoH) / banner.photoW) : 0;
        return `<img src="${escapeHtml(banner.photoUrl)}" alt="" width="${BANNER_TEXT_W}"${
          h ? ` height="${h}"` : ''
        } style="display:block; width:100%; height:auto; border:0; border-radius:10px; margin:6px 0 16px 0;">`;
      })()
    : '';
  const sparkle = `<span style="color:${NY_GOLD};">&#10022;</span>`;
  const label = template
    ? `<p style="margin:0 0 6px 0; font-family:${SANS}; font-size:11px; font-weight:700; letter-spacing:1px; color:${NY_BERRY};">TEMPLATE - shown in the preview only, not in the email until it is switched on under Settings &rarr; Top banner</p>`
    : '';
  return `
  <div style="padding:0 0 20px 0;">
    ${label}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${NY_CREAM}" style="border-collapse:separate; background:${NY_CREAM}; border:1px solid ${NY_LINE}; border-radius:14px;">
      ${cover}
      <tr>
        <td style="padding:22px 20px 20px 20px;">
          <div style="padding:0 4px;">
            ${banner.kicker ? `<p style="margin:0 0 8px 0; font-family:${SANS}; font-size:10.5px; font-weight:800; letter-spacing:3px; color:${NY_BERRY};">${sparkle}&nbsp; ${escapeHtml(banner.kicker.toUpperCase())}&nbsp;&nbsp;${sparkle}</p>` : ''}
            <h2 style="margin:0; font-family:${SERIF}; font-size:28px; font-weight:800; line-height:1.15; color:${NY_PINE};">${escapeHtml(banner.title)}</h2>
            <table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse; margin:12px 0 14px 0;"><tr><td width="44" height="3" bgcolor="${NY_GOLD}" style="width:44px; height:3px; background:${NY_GOLD}; font-size:0; line-height:0;">&nbsp;</td></tr></table>
            ${banner.text ? textToHtml(banner.text, INK, 14.5) : ''}
            ${photo}
          </div>
          ${factRows ? `<table role="presentation" class="tb-table" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse; margin:2px 0 4px 0;"><tbody class="tb-body">${factRows}</tbody></table>` : ''}
          <div style="padding:0 4px;">
            ${button}
            ${banner.note ? `<p style="margin:10px 0 0 0; font-family:${SANS}; font-size:12.5px; line-height:1.5; color:${MUTED};">${escapeHtml(banner.note)}</p>` : ''}
          </div>
        </td>
      </tr>
    </table>
  </div>`;
}

/* ---------- Placeholders (admin preview only) ---------- */

// In the admin preview every template section stays visible: an empty slot
// renders as a labelled dashed box and fills with content once assigned.
function placeholderBox(letter, title, hint) {
  // data-slot-block makes empty sections drop targets for the live editor's
  // drag-and-drop; placeholders never reach the generated draft.
  return `
  <div data-slot-block="${escapeHtml(letter)}" data-empty="1" style="padding:0 0 18px 0;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate; border:2px dashed #d8dce4; border-radius:10px; background:#f7f8fb;">
      <tr>
        <td align="center" style="padding:22px 14px;">
          <p style="margin:0; font-family:${SERIF}; font-size:20px; font-weight:800; letter-spacing:3px; color:#b8c0d2;">SECTION ${escapeHtml(
    letter
  )}</p>
          <p style="margin:6px 0 0 0; font-family:${SANS}; font-size:12px; font-weight:600; color:${MUTED};">${escapeHtml(
    title
  )}</p>
          <p style="margin:4px 0 0 0; font-family:${SANS}; font-size:11px; color:#9aa1b0;">${escapeHtml(hint)}</p>
        </td>
      </tr>
    </table>
  </div>`;
}

/* ---------- Section B: Upcoming Events ---------- */

function renderEventRow(ev, editable) {
  const day = dayParts(ev.event_date);
  const ed = (field) => (editable && ev.id ? ` data-edit="event:${ev.id}:${field}"` : '');
  let range = '';
  const metaHtml = [];
  if (ev.end_date && ev.end_date !== ev.event_date) {
    const end = dayParts(ev.end_date);
    if (ev.end_date.slice(0, 7) === ev.event_date.slice(0, 7)) {
      range = `<span style="font-size:10px; color:#dfe4ee;">-${end.num}</span>`;
    } else {
      // Range crosses a month boundary - "31-2" would mislead, spell it out.
      metaHtml.push(escapeHtml(`Until ${end.num} ${monthLabel(ev.end_date)}`));
    }
  }
  if (ev.location) metaHtml.push(`<span${ed('location')}>${linkify(bindBareLinks(escapeHtml(ev.location)))}</span>`);
  if (ev.time_note) metaHtml.push(`<span${ed('time_note')}>${linkify(bindBareLinks(escapeHtml(ev.time_note)))}</span>`);
  return `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate; background:#ffffff; border:1px solid ${CARD_BORDER}; border-radius:10px;">
    <tr>
      <td width="54" align="center" valign="middle" style="background:${NAVY}; border-radius:10px 0 0 10px; padding:10px 4px;">
        <p style="margin:0; font-family:${SANS}; font-size:9px; font-weight:600; letter-spacing:2px; color:${GOLD};">${day.weekday}</p>
        <p style="margin:1px 0 0 0; font-family:${SERIF}; font-size:20px; font-weight:800; line-height:1; color:#ffffff;">${day.num}${range}</p>
      </td>
      <td valign="middle" style="padding:8px 12px;">
        <p style="margin:0; font-family:${SANS}; font-size:13px; font-weight:600; color:${NAVY}; line-height:1.35;"><span${ed(
    'title'
  )}>${escapeHtml(ev.title)}</span></p>
        ${
          metaHtml.length
            ? `<p style="margin:3px 0 0 0; font-family:${SANS}; font-size:11px; color:${MUTED};">${metaHtml.join(
                ' &nbsp;&bull;&nbsp; '
              )}</p>`
            : ''
        }
      </td>
    </tr>
  </table>`;
}

function renderEventsBlock(events, calendarUrl, editable) {
  if (!events.length) return '';
  const calendarChip = calendarUrl
    ? `<a href="${escapeHtml(
        calendarUrl
      )}" style="display:inline-block; border:1px solid ${GOLD}; border-radius:14px; padding:4px 12px; font-family:${SANS}; font-size:10px; font-weight:600; letter-spacing:2px; color:${GOLD_DEEP}; text-decoration:none;">CALENDAR</a>`
    : '';
  let rows = '';
  let lastMonth = '';
  for (const ev of events) {
    const m = monthLabel(ev.event_date);
    if (m !== lastMonth) {
      lastMonth = m;
      rows += `
      <table role="presentation" cellpadding="0" cellspacing="0" style="margin:10px 0 8px 0;"><tr>
        <td width="7" height="7" style="background:${GOLD}; border-radius:7px; font-size:0; line-height:0;">&nbsp;</td>
        <td style="font-family:${SANS}; font-size:10px; font-weight:600; letter-spacing:3px; color:${NAVY}; padding:0 0 0 8px;">${escapeHtml(
        m.toUpperCase()
      )}</td>
      </tr></table>`;
    }
    rows += `<div style="padding:0 0 7px 0;">${renderEventRow(ev, editable)}</div>`;
  }
  return `
  <div style="padding:0 0 18px 0;">
    ${columnHeading('Save the date', 'Upcoming Events', calendarChip)}
    <div style="padding-top:8px;">${rows}</div>
  </div>`;
}

/* ---------- Section C: Principal's Message ---------- */

function renderPrincipalBlock(principalMessage, editable) {
  if (!principalMessage) return '';
  const week = principalMessage.weekStart || '';
  const canEdit = editable && week;
  return `
  <div style="padding:0 0 18px 0;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;">
      <tr>
        <td style="background:${NAVY}; border-radius:10px 10px 0 0; padding:11px 14px;">
          <p style="margin:0; font-family:${SANS}; font-size:13px; font-weight:600; letter-spacing:2px; color:#ffffff;">PRINCIPAL&#39;S MESSAGE</p>
        </td>
      </tr>
      <tr><td height="3" style="background:${GOLD}; font-size:0; line-height:0;">&nbsp;</td></tr>
      <tr>
        <td style="background:#ffffff; border:1px solid ${CARD_BORDER}; border-top:none; border-radius:0 0 10px 10px; padding:16px 14px 6px 14px;"${
    canEdit ? ` data-principal-week="${week}"${principalMessage.photoUrl ? '' : ' data-no-portrait="1"'}` : ''
  }>
          ${(() => {
            const portrait = principalMessage.photoUrl
              ? `<img src="${escapeHtml(principalMessage.photoUrl)}"${
                  canEdit ? ` data-photo="principal:${week}"` : ''
                } alt="Principal" width="96" align="right" style="width:96px; height:auto; border-radius:8px; margin:0 0 8px 12px;">`
              : '';
            return canEdit
              ? `${portrait}<div class="atext" data-edit="principal:${week}:body">${textToHtml(principalMessage.body, INK, 13.5)}</div>`
              : `<div class="atext">${textToHtml(principalMessage.body, INK, 13.5, portrait)}</div>`;
          })()}
        </td>
      </tr>
    </table>
  </div>`;
}

/* ---------- Article slots D-I ---------- */

const photoUrl = (p) => (typeof p === 'string' ? p : p.url);
const photoAttr = (p, editable) => (editable && typeof p !== 'string' && p.id ? ` data-photo="${p.id}"` : '');
// Width/height ratio from the photo's real size; unknown sizes count as 4:3.
const photoRatio = (p) => (p && p.w > 0 && p.h > 0 ? p.w / p.h : 4 / 3);

// Photos are never cropped - every one shows its whole frame. They sit in
// rows of one or two: two photos side by side share one height, each as wide
// as its shape needs, and no row grows taller than a landscape photo filling
// the width (a bit more in the narrow columns). Portrait shots therefore come
// out smaller and centred instead of cut off or towering over the text.
function renderPhotos(photos, editable, wide, rowWidth = 0) {
  if (!photos || !photos.length) return '';
  const rowW = rowWidth || (wide ? FULL_CARD_TEXT_W : CARD_TEXT_W);
  const maxH = wide || rowWidth ? Math.ceil(rowW * 0.75) : 300;
  let first = true;
  const row = (items, gapAbove) => {
    const ratios = items.map(photoRatio);
    const gaps = PHOTO_GAP * (items.length - 1);
    // One shared height: what fills the row, unless that is too tall - then
    // the row is narrower and centred.
    const h = Math.min((rowW - gaps) / ratios.reduce((sum, r) => sum + r, 0), maxH);
    const exact = ratios.map((r) => h * r);
    const exactTotal = exact.reduce((sum, w) => sum + w, 0) + gaps;
    const total = Math.round(exactTotal);
    const widths = exact.map((w) => Math.max(1, Math.round(w)));
    widths[widths.length - 1] = Math.max(1, total - gaps - widths.slice(0, -1).reduce((sum, w) => sum + w, 0));
    // Exact shares, so both photos keep one height at any row width.
    const pct = (w) => `${((w / exactTotal) * 100).toFixed(3)}%`;
    const one = items.length === 1;
    // Outlook sizes by the width/height attributes; everyone else by the
    // percentages, which keep both photos the same height as a row shrinks.
    const cells = items.map(
      (p, i) => `
        <td width="${widths[i]}" align="center" valign="top" style="width:${pct(exact[i])}; padding:0;">
          <img src="${escapeHtml(photoUrl(p))}"${photoAttr(p, editable)} alt="Newsletter photo" class="${
            one ? 'ph-one' : 'ph-two'
          }" width="${widths[i]}" height="${Math.round(h)}" style="display:block; width:100%; height:auto; margin:0 auto; border-radius:${
            one ? 9 : 8
          }px;">
        </td>`
    );
    const gapCell = `
        <td width="${PHOTO_GAP}" style="width:${pct(PHOTO_GAP)}; padding:0; font-size:0; line-height:0;">&nbsp;</td>`;
    const margin = gapAbove || (first ? 10 : 8);
    first = false;
    return `
    <table role="presentation" class="ph-row" align="center" width="${total}" cellpadding="0" cellspacing="0" style="border-collapse:collapse; width:${total}px; max-width:100%; margin:${margin}px auto 0 auto;">
      <tr>${cells.join(gapCell)}
      </tr>
    </table>`;
  };
  // A picture far wider than a photo (over 3:1 - a banner, a row of sponsor
  // logos) is a strip: it gets its own full-width row straight after the
  // text, before the photos, and never pairs up with one.
  const isStrip = (p) => photoRatio(p) > 3;
  let html = '';
  for (const strip of photos.filter(isStrip)) html += row([strip]);
  const gap = html ? 14 : 0;
  // The layout follows the count: an odd number leads with one photo on its
  // own and pairs the rest; an even number pairs up completely - so two
  // photos sit side by side in one row and no photo is left alone in a
  // half-empty row.
  const list = photos.filter((p) => !isStrip(p));
  if (list.length % 2 === 1) html += row([list.shift()], gap);
  else if (list.length) {
    html += row([list[0], list[1]], gap);
    list.splice(0, 2);
  }
  for (let i = 0; i < list.length; i += 2) html += row([list[i], list[i + 1]]);
  return html;
}

function renderArticle(article, barColor, slotLetter, editable) {
  const ed = (field) => (editable && article.id ? ` data-edit="news:${article.id}:${field}"` : '');
  // Band articles span the full sheet; their photos get the wide sizes.
  const wide = WIDE_SLOTS.includes(article.slot || DEFAULT_SLOT);
  // Optional head-of-grade portrait: small, top-right beside the text - the
  // same treatment as the principal's photo. Content photos stay below.
  const leadPhoto = article.leadPhotoUrl
    ? `<img src="${escapeHtml(article.leadPhotoUrl)}" alt="Section head" width="96" align="right" style="width:96px; height:auto; border-radius:8px; margin:0 0 8px 12px;">`
    : '';
  const slotChip = slotLetter
    ? `<span style="display:inline-block; background:rgba(255,255,255,0.28); border-radius:4px; padding:1px 7px; font-family:${SANS}; font-size:9px; font-weight:600; letter-spacing:1px; margin-right:8px;">${escapeHtml(
        slotLetter
      )}</span>`
    : '';
  // In the live editor the block advertises its slot and the header bar is
  // the drag handle for section drag-and-drop; drafts carry none of this.
  const dragBlock = editable && slotLetter && article.id ? ` data-slot-block="${escapeHtml(slotLetter)}"` : '';
  const dragBar = editable && slotLetter && article.id ? ` data-drag-bar="${article.id}"` : '';
  return `
  <div${dragBlock} style="padding:0 0 18px 0;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;">
      <tr>
        <td${dragBar} style="background:${barColor}; border-radius:10px 10px 0 0; padding:11px 14px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
            <td style="font-family:${SANS}; font-size:14px; font-weight:600; color:#ffffff; line-height:1.35;">${slotChip}<span${ed(
    'title'
  )}>${escapeHtml(article.title)}</span></td>
            ${
              article.sectionLabel
                ? `<td align="right" valign="top" style="font-family:${SANS}; font-size:11px; font-weight:700; letter-spacing:2px; color:#ffffff; opacity:0.95; padding-left:8px; white-space:nowrap;">${escapeHtml(
                    article.sectionLabel.toUpperCase()
                  )}</td>`
                : ''
            }
          </tr></table>
        </td>
      </tr>
      <tr>
        <td style="background:#ffffff; border:1px solid ${CARD_BORDER}; border-top:none; border-radius:0 0 10px 10px; padding:14px 14px 8px 14px;"${
    editable && article.id ? ` data-add-photo="${article.id}"` : ''
  }>
          ${editable ? leadPhoto : ''}<div class="atext"${ed('body')}>${textToHtml(article.body, INK, 13.5, editable ? '' : leadPhoto)}</div>
          ${renderPhotos(article.photos, editable, wide)}
        </td>
      </tr>
    </table>
  </div>`;
}

// The Spotlight (S): a story every parent should see this week, full width
// in BIST yellow, high up - right after the announcement banner and Join
// Circle. The text sits on a white panel inside the yellow frame, so it and
// its links read as easily as in any other story.
const SPOTLIGHT_TEXT_W = FULL_W - 12 - 28; // 6px yellow frame + 14px padding => 612

function renderSpotlight(article, slotLetter, editable) {
  const ed = (field) => (editable && article.id ? ` data-edit="news:${article.id}:${field}"` : '');
  const leadPhoto = article.leadPhotoUrl
    ? `<img src="${escapeHtml(article.leadPhotoUrl)}" alt="Section head" width="104" align="right" style="width:104px; height:auto; border-radius:8px; margin:0 0 8px 14px;">`
    : '';
  const slotChip = slotLetter
    ? `<span style="display:inline-block; background:rgba(13,27,62,0.14); border-radius:4px; padding:1px 7px; font-size:9px; letter-spacing:1px; margin-right:8px;">${escapeHtml(
        slotLetter
      )}</span>`
    : '';
  const kicker = ['In the spotlight', article.sectionLabel].filter(Boolean).join(' · ').toUpperCase();
  const dragBlock = editable && slotLetter && article.id ? ` data-slot-block="${escapeHtml(slotLetter)}"` : '';
  const dragBar = editable && slotLetter && article.id ? ` data-drag-bar="${article.id}"` : '';
  return `
  <div${dragBlock} style="padding:2px 0 20px 0;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${GOLD}" style="border-collapse:separate; background:${GOLD}; border-radius:14px;">
      <tr>
        <td${dragBar} style="padding:16px 20px 13px 20px;">
          <p style="margin:0 0 7px 0; font-family:${SANS}; font-size:10.5px; font-weight:800; letter-spacing:2.5px; line-height:1.3; color:${NAVY_DEEP};">${slotChip}&#9733;&nbsp; ${escapeHtml(
            kicker
          )}</p>
          <h2 style="margin:0; font-family:${SERIF}; font-size:24px; font-weight:800; line-height:1.2; color:${NAVY_DEEP};"><span${ed('title')}>${escapeHtml(
            article.title
          )}</span></h2>
        </td>
      </tr>
      <tr>
        <td style="padding:0 6px 6px 6px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;">
            <tr>
              <td bgcolor="#ffffff" style="background:#ffffff; border-radius:10px; padding:16px 14px 6px 14px;"${
                editable && article.id ? ` data-add-photo="${article.id}"` : ''
              }>
                ${editable ? leadPhoto : ''}<div class="atext"${ed('body')}>${textToHtml(article.body, INK, 14, editable ? '' : leadPhoto)}</div>
                ${renderPhotos(article.photos, editable, true, SPOTLIGHT_TEXT_W)}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </div>`;
}

// Articles carry a slot letter; D/F/H flow down the left column, E/G/I down
// the right, in slot order (matching the original page layout); W/X/Y render
// as full-width bands elsewhere. In placeholder mode an empty slot renders as
// a labelled dashed box instead of disappearing.
function columnHtml(letters, articles, articleHtml, placeholders, strays = []) {
  const known = new Set(CONTENT_SLOTS);
  let html = '';
  for (const letter of letters) {
    const inSlot = articles.filter((a) => (a.slot || DEFAULT_SLOT) === letter);
    if (inSlot.length) {
      html += inSlot.map((a) => articleHtml(a, letter)).join('');
    } else if (placeholders) {
      const left = LEFT_SLOTS.includes(letter);
      const pos = ['top', 'middle', 'bottom'][(left ? LEFT_SLOTS : RIGHT_SLOTS).indexOf(letter)];
      html += placeholderBox(
        letter,
        `${left ? 'Primary' : 'Secondary/Foundation'} - ${left ? 'left' : 'right'} column, ${pos}`,
        'Assign an article to this section in the News list.'
      );
    }
  }
  html += strays.filter((a) => !known.has(a.slot || DEFAULT_SLOT)).map((a) => articleHtml(a, DEFAULT_SLOT)).join('');
  return html;
}

/* ---------- School menus ---------- */

// Titled links curated on the Menus page ("Foundation", "Year 1-5", ...)
// rendered as gold buttons in a navy strip. No links - or the section
// switched off in Settings - means no section in the sent email; the
// preview shows a labelled placeholder instead.
function renderMenusBlock(menus, placeholders, hidden) {
  if (hidden) {
    return placeholders
      ? placeholderBox('M', 'School menus - hidden', 'Hidden from the newsletter - switch it back on under Settings.')
      : '';
  }
  if (!menus || !menus.length) {
    return placeholders
      ? placeholderBox('M', 'School menus', 'Add the menu links (title + web address) on the Menus page.')
      : '';
  }
  const buttons = menus
    .map(
      (m) => `<a href="${escapeHtml(m.url)}" target="_blank" style="display:inline-block; background:${GOLD}; color:${NAVY_DEEP}; font-family:${SANS}; font-size:12px; font-weight:700; letter-spacing:0.5px; text-decoration:none; padding:9px 16px; border-radius:6px; margin:10px 8px 0 0;">${escapeHtml(
        m.title
      )} &rarr;</a>`
    )
    .join('');
  return `
  <div style="padding:0 0 18px 0;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;">
      <tr>
        <td style="background:${NAVY}; border-radius:10px; padding:14px 16px 16px 16px;">
          <p style="margin:0; font-family:${SANS}; font-size:10px; font-weight:600; letter-spacing:3px; color:${GOLD};">SCHOOL MENUS</p>
          <p style="margin:6px 0 0 0; font-family:${SANS}; font-size:12.5px; color:${GOLD_SOFT};">What&rsquo;s on the table this week - pick your year group:</p>
          ${buttons}
        </td>
      </tr>
    </table>
  </div>`;
}

/* ---------- House points ---------- */

// The house standings as one grid of tiles, two to a row (one on phones), in
// the houses' usual order: each tile in its house colour with the crest and
// the house name on the left and, past a thin divider, the points of each
// standing shown this week - "Primary 45", "Secondary 59" - as two-digit
// numbers. Fixed right under the events/principal top block in every issue;
// managers and house points staff keep the numbers current on the Houses page.
const HOUSE_PHASES = [
  ['primary', 'Primary'],
  ['secondary', 'Secondary'],
];

// House names in their brand colour where it is not simply a darker shade of
// the tile (the red Leopards on yellow, the navy Pumas on light blue).
const HOUSE_NAME_INK = { leopards: '#c8202c', pumas: NAVY };

function rgbOf(color) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color || '');
  return m ? [m[1], m[2], m[3]].map((h) => parseInt(h, 16)) : null;
}

// Text, divider and name colours for a tile: white on a dark tile, a deep
// shade of the tile itself on a light one (olive on yellow, slate on blue).
function houseTileInk(color, name) {
  const rgb = rgbOf(color) || rgbOf(NAVY);
  const mix = (target, k) =>
    `#${rgb.map((v, i) => Math.round(v + (target[i] - v) * k).toString(16).padStart(2, '0')).join('')}`;
  const light = (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255 > 0.62;
  const brand = HOUSE_NAME_INK[String(name || '').trim().toLowerCase()];
  // number: the points on the white panel - the house's brand ink, or a deep
  // shade of the tile colour.
  const number = brand || mix([0, 0, 0], light ? 0.62 : 0.35);
  return light
    ? { text: mix([0, 0, 0], 0.7), divider: mix([0, 0, 0], 0.3), name: brand || mix([0, 0, 0], 0.6), number }
    : { text: '#ffffff', divider: mix([255, 255, 255], 0.5), name: brand || mix([0, 0, 0], 0.58), number };
}

// The crest (fitted into a small box by its real size) above the house name.
// The house's crest, as large as the tile allows. A logo already carries the
// house's name, so the name is only its alt text (seen when pictures are
// off); a house without a logo shows its name instead.
function houseCrest(h, ink) {
  const name = escapeHtml(h.name || '');
  const MAX_W = 104;
  const MAX_H = 72;
  if (h.logoUrl) {
    const altStyle = `font-family:Georgia, 'Times New Roman', serif; font-size:15px; line-height:1.15; color:${ink.name}; text-transform:uppercase;`;
    if (h.logoW > 0 && h.logoH > 0) {
      const scale = Math.min(MAX_W / h.logoW, MAX_H / h.logoH);
      const w = Math.max(1, Math.round(h.logoW * scale));
      const ht = Math.max(1, Math.round(h.logoH * scale));
      return `<img src="${escapeHtml(h.logoUrl)}" alt="${name}" width="${w}" height="${ht}" style="display:block; width:${w}px; height:${ht}px; margin:0 auto; border:0; ${altStyle}">`;
    }
    return `<img src="${escapeHtml(h.logoUrl)}" alt="${name}" height="${MAX_H}" style="display:block; height:${MAX_H}px; width:auto; max-width:${MAX_W}px; margin:0 auto; border:0; ${altStyle}">`;
  }
  return `<p style="margin:0; font-family:Georgia, 'Times New Roman', serif; font-size:16px; line-height:1.15; letter-spacing:0.3px; color:${
    ink.name
  }; text-transform:uppercase;">${name}</p>`;
}

const twoDigits = (n) => String(Math.max(0, Math.round(Number(n) || 0))).padStart(2, '0');

function renderHouseGrid(houses, phases) {
  // The points sit on a white panel inside the coloured tile. Gmail's dark
  // mode on Android darkens light backgrounds and lightens dark text, each
  // on its own: dark text straight on a light tile turned pale on pale
  // (Pumas), and a pale tile itself went brown (Leopards' old lemon). A
  // white panel darkens together with its dark text, so the numbers stay
  // readable in either mode, while the tile colours (all below the
  // brightness Gmail darkens) keep the house look. The one-colour gradient
  // keeps them in Gmail's iOS app as well.
  const tile = (h, first) => {
    const color = rgbOf(h.color) ? h.color : NAVY;
    const ink = houseTileInk(color, h.name);
    const rows = phases
      .map(
        ([key, label]) => `
                    <tr>
                      <td valign="middle" style="padding:2px 0; font-family:${SANS}; font-size:13px; font-weight:400; line-height:1.3; color:#4a5568;">${label}</td>
                      <td align="right" valign="middle" style="padding:2px 0 2px 8px; font-family:${SANS}; font-size:22px; font-weight:800; line-height:1.15; color:${ink.number};">${twoDigits(
                        h[`${key}_points`]
                      )}</td>
                    </tr>`
      )
      .join('');
    return `
      <td class="hp-cell" width="50%" valign="top" style="padding:${first ? '0 4px 8px 0' : '0 0 8px 4px'};">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${color}" style="border-collapse:separate; background-color:${color}; background-image:linear-gradient(${color}, ${color}); border-radius:8px;">
          <tr>
            <td width="124" align="center" valign="middle" style="width:124px; padding:12px 6px 12px 10px;">${houseCrest(h, ink)}</td>
            <td valign="middle" style="padding:10px 10px 10px 4px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#ffffff" style="border-collapse:separate; background-color:#ffffff; border-radius:6px;">
                <tr><td style="padding:8px 12px;">
                  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">${rows}
                  </table>
                </td></tr>
              </table>
            </td>
          </tr>
        </table>
      </td>`;
  };
  let rows = '';
  for (let i = 0; i < houses.length; i += 2) {
    const pair = [houses[i], houses[i + 1]];
    rows += `<tr class="hp-row">${tile(pair[0], true)}${
      pair[1] ? tile(pair[1], false) : '<td class="hp-cell hp-fill" width="50%" style="padding:0 0 8px 4px;">&nbsp;</td>'
    }</tr>`;
  }
  return `
  <div style="padding:0 0 12px 0;">
    <h2 style="margin:0 0 12px 0; font-family:${SERIF}; font-size:22px; font-weight:800; line-height:1.2; color:${NAVY};">House Points</h2>
    <table role="presentation" class="hp-table" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
      <tbody class="hp-body">${rows}</tbody>
    </table>
  </div>`;
}

// hidden: { primary, secondary } - standings switched off on the Houses
// page. A standing whose houses all still have 0 points stays out too, so an
// unfilled one never goes out as a column of zeros; with neither, no section.
function renderHousePointsBlock(houses, placeholders, hidden = {}) {
  if (!houses || !houses.length) {
    return placeholders
      ? placeholderBox('HP', 'House Points', 'Add the houses (name, logo, Primary and Secondary points) on the Houses page.')
      : '';
  }
  const notes = [];
  const shown = HOUSE_PHASES.filter(([key, label]) => {
    if (hidden[key]) {
      notes.push(placeholderBox('HP', `${label} House Points - hidden`, 'Hidden from the newsletter - switch it back on from the Houses page.'));
      return false;
    }
    if (!houses.some((h) => Number(h[`${key}_points`]) > 0)) {
      notes.push(placeholderBox('HP', `${label} House Points - no points yet`, 'Shows up once its points are entered on the Houses page.'));
      return false;
    }
    return true;
  });
  const placeholderNotes = placeholders ? notes.join('') : '';
  return (shown.length ? renderHouseGrid(houses, shown) : '') + placeholderNotes;
}

/* ---------- Primary rewards ---------- */

// The Primary Certificates of Recognition block, styled after the school's own page: an orange
// title band, the week's topic in gold ("Generosity of Spirit Certificate
// Winners 12.12.25"), then a bordered table of class -> student names, two
// class/students pairs per row, closed by a congratulations line.
const REWARDS_ORANGE = '#d0562b';
const REWARDS_BORDER = '#b7bfce';
const REWARDS_SHADE = '#dde2ec'; // light grey on the class columns
const REWARDS_GOLD_BG = '#fdf6e4';

function renderAwardsBlock(awards, topic, placeholders) {
  if (!awards || !awards.length) {
    return placeholders
      ? placeholderBox('PR', 'Primary Certificates of Recognition', 'Staff add the topic title and each class&#39;s winners on the Awards page.')
      : '';
  }
  // Class cells sit on a light grey ground, student cells on white - the
  // alternating columns give the table its rhythm.
  const cell = (value, bold, width) =>
    `<td width="${width}" valign="middle" style="font-family:${SANS}; font-size:12.5px; font-weight:${bold ? 600 : 300}; color:${bold ? '#1d47a4' : INK}; background:${bold ? REWARDS_SHADE : '#ffffff'}; padding:10px 12px; border:1px solid ${REWARDS_BORDER};">${escapeHtml(
      value || ''
    )}</td>`;
  let rows = '';
  for (let i = 0; i < awards.length; i += 2) {
    const pair = [awards[i], awards[i + 1]];
    rows += `<tr>${pair
      .map((a) =>
        a
          ? cell(a.grade_stage, true, '22%') + cell(a.student_name, false, '28%')
          : `<td width="22%" style="background:${REWARDS_SHADE}; border:1px solid ${REWARDS_BORDER};">&nbsp;</td><td width="28%" style="background:#ffffff; border:1px solid ${REWARDS_BORDER};">&nbsp;</td>`
      )
      .join('')}</tr>`;
  }
  return `
  <div style="padding:0 0 18px 0;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
      <tr><td style="background:${REWARDS_ORANGE}; border-radius:8px; padding:12px 16px; border-bottom:3px solid ${GOLD};">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
          <td style="font-family:${SANS}; font-size:19px; font-weight:800; color:#ffffff;">Primary Certificates of Recognition</td>
          <td align="right" style="font-size:22px; line-height:1;">\u{1F3C6}</td>
        </tr></table>
      </td></tr>
    </table>
    ${
      topic
        ? `<p style="margin:12px 0 10px 0; font-family:${SANS}; font-size:16px; font-weight:700; line-height:1.35; color:${GOLD_DEEP};">${escapeHtml(
            topic
          )} \u2B50</p>`
        : '<div style="height:12px; font-size:0; line-height:0;">&nbsp;</div>'
    }
    <table role="presentation" class="awards-table" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse; background:#ffffff;">
      ${rows}
      <tr><td colspan="4" align="center" style="background:${REWARDS_GOLD_BG}; font-family:${SANS}; font-size:13.5px; font-weight:700; font-style:italic; color:#1d47a4; padding:11px 10px; border:1px solid ${REWARDS_BORDER};">Congratulations to all our winners! \u{1F38A}</td></tr>
    </table>
  </div>`;
}

/* ---------- Footer ---------- */

// Lines like "Robert Snowden - Principal" become a staff directory grid;
// anything else falls back to plain text.
function parseDirectory(footerNote) {
  const lines = String(footerNote || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  return lines.map((line) => {
    const parts = line.split(/\s+(?:-|-|\||-)\s+/);
    return { name: parts[0], title: parts.slice(1).join(' - ') };
  });
}

/* ---------- Circle partner offers ---------- */

// The partners of Circle (circle.bist.ge), styled like the website's cards:
// the logo and the offer badge in Circle's gold, five to a row. A
// different set every issue when Settings says so (see src/partners.js); the details of each offer
// stay behind the members' login, which the button under the grid links to.
const CIRCLE_GOLD = '#F2B32C';
const CIRCLE_NAVY = '#0D1B3E';
// How many partners, as the newsletter says it: "30+" rather than an exact
// number that changes whenever a partner joins (exact below 10).
const partnerCount = (n) => (n >= 10 ? `${Math.floor(n / 10) * 10}+` : String(n));
const PARTNER_SCHOOL = 'BIST';

function partnerLogo(p) {
  if (!p.logo) return '';
  // Small and visually even: a square logo is 30px tall, wider ones get
  // shorter as they get wider (so a long wordmark does not dwarf a crest),
  // and none is wider than 88px.
  if (!(p.w && p.h)) {
    return `<img src="${escapeHtml(p.logo)}" alt="${escapeHtml(p.partner)}" height="24" class="pt-img" style="height:24px; max-width:88px;">`;
  }
  const ratio = p.w / p.h;
  let h = Math.min(30, Math.max(16, 30 / Math.pow(Math.max(ratio, 1), 0.35)));
  let w = h * ratio;
  if (w > 88) {
    w = 88;
    h = 88 / ratio;
  }
  w = Math.max(1, Math.round(w));
  h = Math.max(1, Math.round(h));
  return `<img src="${escapeHtml(p.logo)}" alt="${escapeHtml(p.partner)}" width="${w}" height="${h}" class="pt-img">`;
}

// Rough line count for text in a partner tile (about `perLine` characters a
// line), so every tile of an issue can reserve room for the longest name and
// badge and the tiles stay level - BGA's Georgian names run long.
function tileLines(text, perLine) {
  let lines = 1;
  let len = 0;
  for (const word of String(text || '').split(/\s+/).filter(Boolean)) {
    if (len && len + 1 + word.length > perLine) {
      lines += 1;
      len = word.length;
    } else {
      len += (len ? 1 : 0) + word.length;
    }
  }
  return Math.min(lines, 4);
}

function renderPartnersBlock(partners, placeholders, hidden) {
  if (hidden) {
    return placeholders
      ? placeholderBox('P', 'Partner offers - hidden', 'Hidden from the newsletter - switch it back on under Settings.')
      : '';
  }
  if (!partners || !partners.list || !partners.list.length) {
    return placeholders
      ? placeholderBox('P', 'Partner offers', 'Circle partner offers from circle.bist.ge appear here automatically.')
      : '';
  }
  const site = partners.site || 'https://circle.bist.ge';
  const host = site.replace(/^https?:\/\//, '');
  // Logo and badge only, five to a row. On phones the rows dissolve and the
  // tiles run on three to a line (the empty fillers drop out); the fixed logo
  // and badge heights keep every tile the same height either way.
  const PER_ROW = 5;
  const badgeH = 16 * Math.max(1, ...partners.list.map((p) => tileLines(p.badge, 10))) + 10;
  // One line per tile, styled by the classes in PARTNER_CSS: the partner grid
  // is the biggest part of an issue, and Gmail cuts off emails over about 102 KB.
  const tile = (p) =>
    `<td class="pt-cell" width="20%" valign="top" style="padding:4px;"><table role="presentation" class="pt-card" width="100%" cellpadding="0" cellspacing="0"><tr><td class="pt-logo" height="34" align="center" valign="middle">${partnerLogo(p)}</td></tr><tr><td class="pt-bd" height="${badgeH}" align="center" valign="middle">${
      p.badge
        ? `<span class="pt-badge" style="background:${CIRCLE_GOLD}; color:${CIRCLE_NAVY};">${escapeHtml(p.badge)}</span>`
        : '&nbsp;'
    }</td></tr></table></td>`;
  // On phones the tiles run three to a line - two when a badge has a word
  // too long for a third of the screen (Georgian words often are), so every
  // tile stays the same size.
  const longWord = partners.list.some((p) => String(p.badge || '').split(/\s+/).some((w) => w.length > 9));
  let rows = '';
  for (let i = 0; i < partners.list.length; i += PER_ROW) {
    const row = partners.list.slice(i, i + PER_ROW);
    rows += `<tr class="pt-row">${row.map(tile).join('')}${'<td class="pt-fill" width="20%" style="padding:4px;">&nbsp;</td>'.repeat(
      PER_ROW - row.length
    )}</tr>`;
  }
  const more = partners.total > partners.list.length ? `See all ${partnerCount(partners.total)} offers` : 'See every offer';
  return `
  <div style="padding:4px 0 18px 0;">
    ${columnHeading('Circle - member benefits', 'Partner offers')}
    <p style="margin:2px 0 6px 0; font-family:${SANS}; font-size:13.5px; line-height:1.6; color:${INK};">Through Circle, ${PARTNER_SCHOOL} families and staff get special prices from our partners. Log in at <a href="${escapeHtml(
      site
    )}" target="_blank" style="color:${NAVY}; font-weight:600;">${escapeHtml(host)}</a> to see each offer and how to use it.</p>
    <table role="presentation" class="pt-table${longWord ? ' pt-two' : ''}" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse; table-layout:fixed;">
      <tbody class="pt-body">${rows}</tbody>
    </table>
    <table role="presentation" align="center" cellpadding="0" cellspacing="0" style="border-collapse:separate; margin:12px auto 0 auto;">
      <tr><td style="background:${CIRCLE_GOLD}; border-radius:999px; padding:10px 22px;">
        <a href="${escapeHtml(site)}" target="_blank" style="font-family:${SANS}; font-size:13.5px; font-weight:800; color:${CIRCLE_NAVY}; text-decoration:none;">${more} on ${escapeHtml(
          host
        )} &rsaquo;</a>
      </td></tr>
    </table>
  </div>`;
}

/* ---------- Join Circle: the invitation to register ---------- */

// Right after the calendar and the principal's message: an invitation to
// join Circle, the BIST community programme, with a button straight to the
// registration form on circle.bist.ge (?join=1 opens it on Register).
function renderJoinCircleBlock(partners, placeholders, hidden) {
  if (hidden) {
    return placeholders
      ? placeholderBox('J', 'Join Circle - hidden', 'Hidden from the newsletter - switch it back on under Settings.')
      : '';
  }
  const site = ((partners && partners.site) || 'https://circle.bist.ge').replace(/\/+$/, '');
  const host = site.replace(/^https?:\/\//, '');
  const join = `${site}/?join=1`;
  const offers = partners && partners.total ? `special prices from ${partnerCount(partners.total)} partner businesses` : 'special prices from partner businesses';
  const steps = [
    `Go to <a href="${escapeHtml(join)}" target="_blank" style="color:${CIRCLE_GOLD}; font-weight:700;">${escapeHtml(host)}</a> and choose Parent / Guardian or Employee.`,
    'Enter your email. Parents and guardians also add their child&rsquo;s personal number; staff use their school email.',
    'Open the link we email you and choose a password.',
  ];
  const stepRows = steps
    .map(
      (s, i) =>
        `<tr><td width="32" valign="top" style="padding:0 0 8px 0;"><span style="display:inline-block; width:22px; height:22px; border-radius:11px; background:${CIRCLE_GOLD}; color:${CIRCLE_NAVY}; font-family:${SANS}; font-size:12px; font-weight:800; line-height:22px; text-align:center;">${
          i + 1
        }</span></td><td valign="top" style="padding:2px 0 8px 0; font-family:${SANS}; font-size:14px; line-height:1.55; color:#ffffff;">${s}</td></tr>`
    )
    .join('');
  return `
  <div style="padding:2px 0 18px 0;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate; background:${CIRCLE_NAVY}; border-radius:14px;">
      <tr><td style="padding:22px 24px 20px 24px;">
        <p style="margin:0 0 6px 0; font-family:${SANS}; font-size:10px; font-weight:700; letter-spacing:3px; color:${CIRCLE_GOLD};">CIRCLE &bull; THE BIST COMMUNITY</p>
        <h2 style="margin:0 0 10px 0; font-family:${SERIF}; font-size:24px; font-weight:800; line-height:1.2; color:#ffffff;">Join Circle in two minutes</h2>
        <p style="margin:0 0 16px 0; font-family:${SANS}; font-size:14.5px; line-height:1.6; color:${GOLD_SOFT};">Circle brings BIST parents, school society and children together: ${offers} across Tbilisi, community events, and masterclasses on the topics you vote for.</p>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">${stepRows}</table>
        <table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:separate; margin:10px 0 0 0;">
          <tr><td style="background:${CIRCLE_GOLD}; border-radius:999px; padding:11px 24px;"><a href="${escapeHtml(join)}" target="_blank" style="font-family:${SANS}; font-size:14px; font-weight:800; color:${CIRCLE_NAVY}; text-decoration:none;">Register now &rsaquo;</a></td></tr>
        </table>
        <p style="margin:12px 0 0 0; font-family:${SANS}; font-size:12.5px; line-height:1.5; color:${GOLD_SOFT};">Already a member? <a href="${escapeHtml(site)}/?login=1" target="_blank" style="color:${CIRCLE_GOLD}; font-weight:700;">Log in</a> to see every offer.</p>
      </td></tr>
    </table>
  </div>`;
}

function renderFooter(footerNote, newsletterName, schoolName, issueDateLabel) {
  const entries = parseDirectory(footerNote);
  const hasDirectory = entries.length > 0 && entries.some((e) => e.title);
  let directoryHtml = '';
  if (hasDirectory) {
    let rows = '';
    for (let i = 0; i < entries.length; i += 3) {
      const triple = entries.slice(i, i + 3);
      rows += `<tr>${triple
        .map(
          (e) => `
        <td class="dir-cell" width="33%" valign="top" align="center" style="padding:7px 10px; text-align:center;">
          <p style="margin:0; font-family:${SANS}; font-size:12px; font-weight:600; color:#ffffff;">${escapeHtml(
            e.name
          )}</p>
          ${
            e.title
              ? `<p style="margin:2px 0 0 0; font-family:${SANS}; font-size:10px; letter-spacing:1px; color:${GOLD};">${escapeHtml(
                  e.title
                )}</p>`
              : ''
          }
        </td>`
        )
        .join('')}${triple.length < 3 ? `<td class="dir-fill" width="${(3 - triple.length) * 33}%">&nbsp;</td>` : ''}</tr>`;
    }
    directoryHtml = `
      <table role="presentation" class="dir-table" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse; margin-bottom:16px;">${rows}</table>
      <div style="margin:0 auto 16px auto;">${goldDivider(42, 'center')}</div>`;
  } else if (footerNote) {
    directoryHtml = `<div style="margin-bottom:12px;">${textToHtml(footerNote, '#8b97b8', 12)}</div>`;
  }
  return `
    <tr><td height="5" style="background:${GOLD}; font-size:0; line-height:0;">&nbsp;</td></tr>
    <tr>
      <td class="foot-pad" align="center" style="background:${NAVY_DEEP}; padding:26px 24px 24px 24px;">
        ${directoryHtml}
        <p style="margin:0; font-family:${SERIF}; font-size:19px; font-weight:800; letter-spacing:3px; color:#ffffff;">${escapeHtml(
    newsletterName.toUpperCase()
  )}</p>
        <p style="margin:7px 0 0 0; font-family:${SANS}; font-size:10px; letter-spacing:2px; color:${GOLD};">NEWSLETTER BY ${escapeHtml(
    schoolName.toUpperCase()
  )}</p>
        <p style="margin:12px 0 0 0; font-family:${SANS}; font-size:11px; color:#8b97b8;">${escapeHtml(
    issueDateLabel
  )}</p>
      </td>
    </tr>`;
}

/* ---------- The full issue ---------- */

// Gmail cuts off an email whose HTML is over about 102 KB ("View entire
// message"), so the finished issue drops what costs bytes without showing:
// indentation, HTML comments and the spaces inside inline styles.
function compactHtml(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\n\s+/g, '\n')
    .replace(/ style="([^"]*)"/g, (m, css) => ` style="${css.replace(/\s*([;:,])\s*/g, '$1').replace(/;$/, '')}"`);
}

// The partner tiles' look, written once for all of them: 30-odd tiles each
// carrying these styles cost over 10 KB, and Gmail cuts off emails over about
// 102 KB. The badge keeps its colours inline, for email apps that drop <style>.
const PARTNER_CSS = `
  .pt-card { background: #ffffff; border: 1px solid #E7E4DB; border-radius: 12px; }
  .pt-logo { padding: 12px 4px 0 4px; }
  .pt-img { max-width: 100%; vertical-align: middle; border: 0; }
  .pt-bd { padding: 6px 4px 10px 4px; }
  .pt-badge { display: inline-block; font-family: ${SANS}; font-size: 12px; font-weight: 800; line-height: 16px; padding: 4px 9px; border-radius: 14px; }`;

function renderNewsletter(data) {
  const {
    newsletterName = 'The Roar',
    schoolName = 'British International School of Tbilisi',
    issueDate,
    quote,
    events = [],
    principalMessage,
    articles = [],
    footerNote = '',
    calendarUrl = '',
  } = data;

  const issueDateLabel = formatIssueDate(issueDate);
  const placeholders = Boolean(data.placeholders);
  const editable = Boolean(data.editable);
  const fontBase = data.fontBase || '';

  // Optional masthead background photo behind "THE ROAR". The navy stays as
  // background-color so the white text is readable while the image loads (or
  // in clients that strip background images, e.g. Outlook desktop).
  const mastheadUrl = data.mastheadUrl || '';
  const mastheadBg = mastheadUrl
    ? ` background="${escapeHtml(mastheadUrl)}" style="background-color:${NAVY_DEEP}; background-image:url('${escapeHtml(
        mastheadUrl
      )}'); background-size:cover; background-position:center; background-repeat:no-repeat; padding:26px 30px 24px 30px;"`
    : ` style="background:${NAVY_DEEP}; background-color:${NAVY_DEEP}; padding:26px 30px 24px 30px;"`;
  const mastheadEdit = editable ? ` data-masthead="1"${mastheadUrl ? '' : ' data-no-bg="1"'}` : '';

  let barIndex = 0;
  const articleHtml = (a, letter) =>
    renderArticle(a, BAR_COLORS[barIndex++ % BAR_COLORS.length], placeholders ? letter : null, editable);

  const eventsHtml = events.length
    ? renderEventsBlock(events, calendarUrl, editable)
    : placeholders
      ? placeholderBox('B', 'Upcoming Events', 'Add events on the Events page.')
      : '';
  const principalHtml = principalMessage
    ? renderPrincipalBlock(principalMessage, editable)
    : placeholders
      ? placeholderBox('C', "Principal's Message", "Written on the Principal's message page.")
      : '';

  // Phones read top-down, so the stacked order there is: principal's message
  // first, then the events calendar, then the articles. Desktop keeps the
  // print layout (events left, principal right). Implemented with a small
  // mobile-only copy of the principal block: hidden by default (and from
  // Outlook via mso-hide), shown on <=640px while the in-column copy hides.
  const mobilePrincipal = principalHtml
    ? `<div class="mob-principal" style="display:none; max-height:0; overflow:hidden; mso-hide:all;">${principalHtml}</div>`
    : '';
  const leftColumn = columnHtml(LEFT_SLOTS, articles, articleHtml, placeholders, articles);
  // The Spotlight (S), when the layout team has put a story there.
  const inSpotlight = articles.filter((a) => a.slot === 'S');
  const spotlightHtml = inSpotlight.length
    ? inSpotlight.map((a) => renderSpotlight(a, placeholders ? 'S' : null, editable)).join('')
    : placeholders
      ? placeholderBox('S', 'Spotlight - full width in yellow, below Join Circle', 'Move a story here to put it in front of every parent - for that issue only.')
      : '';
  const rightColumn = columnHtml(RIGHT_SLOTS, articles, articleHtml, placeholders);

  // Dedicated full-width sections: Whole School (W) above the two columns,
  // Sixth Form (X) and Co-Curricular (Y) below them. An empty band collapses
  // entirely in drafts and shows a labelled placeholder in the preview.
  const bandHtml = (letter, label, hint) => {
    const inSlot = articles.filter((a) => (a.slot || DEFAULT_SLOT) === letter);
    if (inSlot.length) return inSlot.map((a) => articleHtml(a, letter)).join('');
    return placeholders ? placeholderBox(letter, label, hint) : '';
  };
  // Primary/Secondary news leads; the full-width sections follow, with
  // Whole School first among them.
  const lowerBands =
    bandHtml('W', 'Whole School - full width', 'Whole School stories run full width here, right under the news columns.') +
    bandHtml('X', 'Sixth Form - full width', 'Sixth Form stories run full width here, below Whole School.') +
    bandHtml('Y', 'Co-Curricular - full width', 'Co-Curricular stories run full width here, at the bottom.');
  const lowerBandsRow = lowerBands
    ? `
    <tr>
      <td class="wrap-pad" style="padding:0 14px 6px 14px;">${lowerBands}</td>
    </tr>`
    : '';
  // Circle partner offers close the issue, just above the footer.
  const partnersHtml = renderPartnersBlock(data.partners, placeholders, data.partnersHidden);
  const partnersRow = partnersHtml
    ? `
    <tr>
      <td class="wrap-pad" style="padding:0 14px 6px 14px;">${partnersHtml}</td>
    </tr>`
    : '';

  const quoteBlock =
    quote && quote.text
      ? `
    <tr>
      <td class="quote-pad" style="background:${NAVY_DEEP}; background-color:${NAVY_DEEP}; padding:30px 36px 28px 36px; text-align:center;">
        <p style="margin:0; font-family:${SERIF}; font-size:46px; font-weight:800; line-height:0.6; color:${GOLD};">&ldquo;</p>
        <p style="margin:8px 0 0 0; font-family:${SERIF}; font-style:italic; font-size:18px; font-weight:300; color:#ffffff; line-height:1.6;"${
          editable && quote.weekStart ? ` data-edit="quote:${quote.weekStart}:text"` : ''
        }>${escapeHtml(quote.text)}</p>
        ${
          quote.author
            ? `<div style="margin-top:14px;">${goldDivider(36, 'center')}</div>
        <p style="margin:10px 0 0 0; font-family:${SANS}; font-size:10px; font-weight:600; letter-spacing:3px; text-transform:uppercase; color:${GOLD};"${
                editable && quote.weekStart ? ` data-edit="quote:${quote.weekStart}:author"` : ''
              }>${escapeHtml(editable ? quote.author : quote.author.toUpperCase())}</p>`
            : ''
        }
      </td>
    </tr>`
      : placeholders
        ? `<tr><td style="padding:16px 14px 0 14px;">${placeholderBox(
            'A',
            'Quote of the week',
            "Added together with the principal's message."
          )}</td></tr>`
        : '';

  return compactHtml(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(newsletterName)} - ${escapeHtml(issueDateLabel)}</title>
<meta name="x-apple-disable-message-reformatting">
<style>
${fontFaceCss(fontBase)}
</style>
<style>
  ${PARTNER_CSS}
  ${MOBILE_CSS}
</style>
</head>
<body style="margin:0; padding:0; background:${PAGE_BG}; -webkit-text-size-adjust:100%;"${
    editable ? ` data-csrf="${escapeHtml(data.csrf || '')}" data-max-words="${data.maxWords || MAX_ARTICLE_WORDS}"` : ''
  }>
  <center>
  <table role="presentation" class="sheet" width="680" cellpadding="0" cellspacing="0" style="border-collapse:collapse; width:680px; max-width:100%; background:${IVORY};">

    <!-- A: masthead -->
    <tr><td height="6" style="background:${GOLD}; font-size:0; line-height:0;">&nbsp;</td></tr>
    <tr>
      <td class="mast-pad"${mastheadBg}${mastheadEdit}>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
          <tr>
            <td class="mast-cell" valign="bottom">
              <h1 class="mast-title" style="margin:0; font-family:${SERIF}; font-size:52px; font-weight:800; letter-spacing:5px; line-height:1; color:#ffffff;">${escapeHtml(
    newsletterName.toUpperCase()
  )}</h1>
            </td>
            <td class="mast-side" align="right" valign="bottom" style="padding-left:12px;">
              <p style="margin:0 0 3px 0; font-family:${SANS}; font-size:9px; font-weight:600; letter-spacing:3px; color:${GOLD};">NEWSLETTER BY</p>
              <p style="margin:0; font-family:${SANS}; font-size:12px; font-weight:600; color:#ffffff;">${escapeHtml(
    schoolName
  )}</p>
              <p style="margin:5px 0 0 0; font-family:${SANS}; font-size:9px; letter-spacing:2px; color:${GOLD_SOFT};">WEEKLY &bull; ${escapeHtml(
    issueDateLabel.toUpperCase()
  )}</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
    ${quoteBlock}

    <!-- B/C + article slots: two columns, as in the print layout -->
    <tr>
      <td class="wrap-pad" style="padding:20px 14px 6px 14px;">
        ${mobilePrincipal}
        <!-- Fixed top block: the events calendar and the principal's message
             always come first, whatever the week's stories are. -->
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
          <tr>
            <td class="col" width="${COL_W}" valign="top">${eventsHtml || '&nbsp;'}</td>
            <td class="gutter" width="16" style="font-size:0; line-height:0;">&nbsp;</td>
            <td class="col" width="${COL_W}" valign="top">${principalHtml ? `<div class="desk-principal">${principalHtml}</div>` : '&nbsp;'}</td>
          </tr>
        </table>
        <!-- Right after the calendar and the principal's message: the
             announcement banner, then the Circle invitation (the masterclass
             it announces is for Circle members), then the Spotlight. -->
        ${renderTopBanner(data.topBanner, placeholders)}
        ${renderJoinCircleBlock(data.partners, placeholders, data.joinCircleHidden)}
        ${spotlightHtml}
        ${renderHousePointsBlock(data.houses, placeholders, data.housePointsHidden)}
        ${renderMenusBlock(data.menus, placeholders, data.menusHidden)}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
          <tr>
            <td class="col" width="${COL_W}" valign="top">${leftColumn || '&nbsp;'}</td>
            <td class="gutter" width="16" style="font-size:0; line-height:0;">&nbsp;</td>
            <td class="col" width="${COL_W}" valign="top">${rightColumn || '&nbsp;'}</td>
          </tr>
        </table>
        ${renderAwardsBlock(data.awards, data.awardTopic, placeholders)}
      </td>
    </tr>
    ${lowerBandsRow}
    ${partnersRow}

    ${renderFooter(footerNote, newsletterName, schoolName, issueDateLabel)}
  </table>
  </center>
  ${
    // The CSRF token travels as an attribute on <body> - the page's CSP
    // (script-src 'self') forbids inline scripts, so an inline
    // window.CSRF assignment would be silently blocked and every editor
    // save would fail with 403.
    editable ? `<script src="/js/preview-editor.js"></script>` : ''
  }
</body>
</html>`);
}

// One article rendered exactly as the newsletter will show it, at column
// width - the live preview beside the news form. Photo sources are limited
// to data URIs, local uploads and http(s) images.
function renderArticlePreview({ title, body, sectionLabel = '', photos = [] } = {}) {
  // Each photo is a URL string, or {url, w, h} when its size is known.
  const safePhotos = (Array.isArray(photos) ? photos : [])
    .map((p) => (typeof p === 'string' ? { url: p } : p || {}))
    .filter((p) => typeof p.url === 'string' && /^(data:image\/|\/uploads\/|https?:\/\/)/.test(p.url))
    .slice(0, 12)
    .map((p) => ({ id: null, url: p.url, w: Number(p.w) || 0, h: Number(p.h) || 0 }));
  const article = {
    id: null,
    title: String(title || '').slice(0, 200) || 'Untitled article',
    body: String(body || '').slice(0, 20000) || 'Start typing the article text…',
    sectionLabel: String(sectionLabel || ''),
    photos: safePhotos,
  };
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Article preview</title>
<style>
${fontFaceCss('')}
</style>
</head>
<body style="margin:0; padding:18px 10px; background:${IVORY};">
  <center>
  <table role="presentation" width="${COL_W}" cellpadding="0" cellspacing="0" style="border-collapse:collapse; width:${COL_W}px; max-width:100%;">
    <tr><td>${renderArticle(article, BAR_COLORS[0], null, false)}</td></tr>
  </table>
  </center>
</body>
</html>`;
}

// The top banner on its own, as a complete email - for sending an
// announcement separately (say, to everyone taking part), pasted into
// Mailchimp's code editor. It looks exactly as in the newsletter, switched
// on whatever its state; small print that points at other sections of the
// newsletter ("just below") is left out, as this email has none. The marked
// part is the section alone, for pasting into a code block of another design.
function renderBannerEmail(banner, { fontBase = '', schoolName = '' } = {}) {
  const note = /\b(below|above)\b/i.test(banner.note || '') ? '' : banner.note;
  const section = renderTopBanner({ ...banner, state: 'on', note }, false);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<title>${escapeHtml(banner.title || '')}</title>
<style>
${fontFaceCss(fontBase)}
</style>
<style>
${MOBILE_CSS}
</style>
</head>
<body style="margin:0; padding:0; background:${PAGE_BG}; -webkit-text-size-adjust:100%;">
  <center>
  <table role="presentation" class="sheet" width="680" cellpadding="0" cellspacing="0" style="border-collapse:collapse; width:680px; max-width:100%; background:${IVORY};">
    <tr><td height="6" style="background:${GOLD}; font-size:0; line-height:0;">&nbsp;</td></tr>
    <tr>
      <td class="wrap-pad" style="padding:20px 14px 4px 14px;">
<!-- SECTION START - copy from here to the SECTION END line to paste the section alone -->
${section}
<!-- SECTION END -->
      </td>
    </tr>
    <tr><td align="center" style="padding:0 14px 22px 14px; font-family:${SANS}; font-size:11px; letter-spacing:1px; color:${MUTED};">${escapeHtml(
    schoolName
  )}</td></tr>
  </table>
  </center>
</body>
</html>
`;
}

// Branded template for reminder emails to staff (navy + gold, red for the
// hard-deadline variant via headingColor).
function renderReminderEmail({ heading, headingColor, bodyHtml, buttonUrl, buttonLabel, schoolName, fontBase }) {
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="x-apple-disable-message-reformatting"><title>${escapeHtml(heading)}</title><style>
${fontFaceCss(fontBase || '')}
@media only screen and (max-width: 640px) { .sheet { width: 100% !important; margin: 0 !important; } }
</style></head>
<body style="margin:0; padding:0; background:${PAGE_BG}; -webkit-text-size-adjust:100%;">
  <center>
  <table role="presentation" class="sheet" width="560" cellpadding="0" cellspacing="0" style="border-collapse:collapse; width:560px; max-width:100%; background:#ffffff; margin:24px 0;">
    <tr><td height="5" style="background:${GOLD}; font-size:0; line-height:0;">&nbsp;</td></tr>
    <tr><td style="background:${NAVY_DEEP}; padding:18px 26px; font-family:${SERIF}; font-size:24px; font-weight:800; letter-spacing:3px; color:#ffffff;">THE ROAR</td></tr>
    <tr><td style="background:${escapeHtml(headingColor)}; padding:14px 26px; font-family:${SANS}; font-size:17px; font-weight:600; color:#ffffff;">${escapeHtml(
    heading
  )}</td></tr>
    <tr><td style="padding:22px 26px 8px 26px; font-family:${SANS};">${bodyHtml}</td></tr>
    ${
      buttonUrl
        ? `<tr><td style="padding:8px 26px 26px 26px;">
      <a href="${escapeHtml(buttonUrl)}" style="display:inline-block; background:${NAVY}; color:#ffffff; font-family:${SANS}; font-size:15px; font-weight:600; text-decoration:none; padding:13px 26px; border-radius:8px; border-bottom:3px solid ${GOLD_DEEP};">${escapeHtml(
            buttonLabel || 'Open the admin panel'
          )}</a></td></tr>`
        : ''
    }
    <tr><td style="padding:12px 26px 22px 26px; font-family:${SANS}; font-size:12px; color:#6b7280;">${escapeHtml(
    schoolName
  )} - automated newsletter reminder.</td></tr>
  </table>
  </center>
</body>
</html>`;
}

module.exports = {
  renderNewsletter,
  renderBannerEmail,
  renderReminderEmail,
  renderArticlePreview,
  escapeHtml,
  textToHtml,
  PALETTE: { NAVY, NAVY_DEEP, GOLD, GOLD_DEEP, IVORY, INK },
  WIDTHS: { CARD_TEXT_W, PAIR_W },
};
