// The panel's frame and the conveniences every page shares:
//  - the menu drawer on phones and tablets,
//  - light / dark theme (T), remembered in this browser,
//  - the countdown to the moment the newsletter draft is built,
//  - the command palette (Ctrl/Cmd+K or /): jump to any page, run an action,
//    or search stories, events and people,
//  - keyboard shortcuts (G then a letter, C for a new story, ? for the list),
//  - small toasts, a warning before leaving a half-filled form, character
//    counters, photo drop zones with previews, quick table filters, a busy
//    state on submit buttons and section links on long pages.
// Pages work without any of it; this only adds on top.
(function () {
  'use strict';

  var root = document.documentElement;
  var isMac = /Mac|iPhone|iPad/.test((navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '');
  var $ = function (sel, el) { return (el || document).querySelector(sel); };
  var $$ = function (sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); };

  var ICON = {
    plus: '<path d="M12 5v14M5 12h14"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m4 7 8 6 8-6"/>',
    phone: '<rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M2.5 12h2M19.5 12h2M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
    moon: '<path d="M19.5 14.5A7.8 7.8 0 1 1 9.5 4.5a6.3 6.3 0 0 0 10 10z"/>',
    monitor: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
    keyboard: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6.5 10h.01M9.5 10h.01M12.5 10h.01M15.5 10h.01M17.5 10h.01M7 14h10"/>',
    logout: '<path d="M14.5 4h3.5a1.5 1.5 0 0 1 1.5 1.5v13A1.5 1.5 0 0 1 18 20h-3.5"/><path d="m10 8-4 4 4 4M6 12h9.5"/>',
    story: '<rect x="4" y="3.5" width="16" height="17" rx="2.5"/><path d="M8 8h8M8 12h8M8 16h5"/>',
    event: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
    person: '<circle cx="12" cy="8.5" r="4"/><path d="M4.5 20.5c1-4 4-6 7.5-6s6.5 2 7.5 6"/>',
    upload: '<path d="M12 16V4.5M7.5 9 12 4.5 16.5 9"/><path d="M4.5 15.5V18a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-2.5"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  };
  function svg(paths) {
    return '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + paths + '</svg>';
  }
  function store(key, value) {
    try {
      if (value === undefined) return localStorage.getItem(key);
      localStorage.setItem(key, value);
    } catch (e) {}
    return null;
  }
  function typing(el) {
    el = el || document.activeElement;
    if (!el) return false;
    var tag = el.tagName;
    return el.isContentEditable || tag === 'TEXTAREA' || tag === 'SELECT' || (tag === 'INPUT' && !/^(checkbox|radio|button|submit|reset|file)$/i.test(el.type));
  }

  /* ---------------- toasts ---------------- */
  function toast(message) {
    var box = $('#toasts');
    if (!box) return;
    var t = document.createElement('div');
    t.className = 'toast';
    t.textContent = message;
    box.appendChild(t);
    setTimeout(function () {
      t.classList.add('is-leaving');
      setTimeout(function () { t.remove(); }, 250);
    }, 2600);
  }
  window.roarToast = toast;

  /* ---------------- theme ---------------- */
  var media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  function applyTheme(pref) {
    var dark = pref === 'dark' || (pref === 'auto' && media && media.matches);
    root.setAttribute('data-theme', dark ? 'dark' : 'light');
    root.setAttribute('data-theme-pref', pref);
    var meta = $('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#07101f' : '#0f1d3a');
  }
  function setTheme(pref, quiet) {
    store('roar-theme', pref);
    applyTheme(pref);
    if (!quiet) toast(pref === 'auto' ? 'Theme follows your device' : pref === 'dark' ? 'Dark theme on' : 'Light theme on');
  }
  function toggleTheme() {
    setTheme(root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
  }
  if (media && media.addEventListener) {
    media.addEventListener('change', function () {
      if ((root.getAttribute('data-theme-pref') || 'auto') === 'auto') applyTheme('auto');
    });
  }
  document.addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('[data-theme-toggle]')) toggleTheme();
  });

  /* ---------------- drawer (phones & tablets) ---------------- */
  function openDrawer() {
    root.classList.add('drawer-open');
    var first = $('#sidebar .nav-link.is-on') || $('#sidebar .nav-link');
    if (first) first.focus({ preventScroll: true });
  }
  function closeDrawer() {
    root.classList.remove('drawer-open');
  }
  document.addEventListener('click', function (e) {
    if (!e.target.closest) return;
    if (e.target.closest('[data-open-drawer]')) openDrawer();
    else if (e.target.closest('[data-close-drawer]')) closeDrawer();
  });

  /* ---------------- countdown to the draft ---------------- */
  function parts(ms) {
    var s = Math.max(0, Math.floor(ms / 1000));
    return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 };
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  var WEEK = 7 * 86400000;
  function tickCountdowns() {
    var now = Date.now();
    $$('[data-countdown]').forEach(function (el) {
      var at = Date.parse(el.getAttribute('data-countdown'));
      if (isNaN(at)) return;
      var left = at - now;
      var p = parts(left);
      var done = left <= 0;
      el.classList.toggle('is-built', done);
      el.classList.toggle('is-due', !done && left < 3600000 * 3);
      var label = $('[data-countdown-text]', el);
      if (label) {
        label.textContent = done
          ? 'Draft built · proofing'
          : 'Draft builds in ' + (p.d ? p.d + 'd ' + p.h + 'h' : p.h ? p.h + 'h ' + pad(p.m) + 'm' : p.m + 'm');
      }
      var bar = $('[data-countdown-bar]', el);
      if (bar) bar.style.width = (done ? 100 : Math.max(2, Math.min(100, (1 - left / WEEK) * 100))).toFixed(1) + '%';
      ['d', 'h', 'm', 's'].forEach(function (k) {
        var out = $('[data-cd-' + k + ']', el);
        if (out) out.textContent = k === 'd' ? String(p.d) : pad(p[k]);
      });
    });
  }

  /* ---------------- command palette ---------------- */
  var palette = $('#palette');
  var pInput = $('#palette-input');
  var pList = $('#palette-list');
  var rendered = [];
  var activeIndex = 0;
  var searchTimer = null;
  var searchSeq = 0;
  var remote = [];
  var lastFocus = null;

  function commands() {
    var list = [];
    $$('.side-nav .nav-link').forEach(function (a) {
      var key = a.getAttribute('data-key');
      list.push({
        group: 'Go to',
        label: ($('.nav-text', a) || a).textContent.trim(),
        href: a.getAttribute('href'),
        iconHtml: ($('svg', a) || {}).outerHTML || '',
        hint: key ? 'G ' + key.toUpperCase() : '',
      });
    });
    var dark = root.getAttribute('data-theme') === 'dark';
    list.push({ group: 'Actions', label: 'Write a news story', href: '/news/new', icon: ICON.plus, hint: 'C', words: 'new add article post' });
    list.push({ group: 'Actions', label: 'Add an event', href: '/events/new', icon: ICON.plus, words: 'new calendar date' });
    list.push({ group: 'Actions', label: 'See the email as parents get it', href: '/newsletter/preview?view=final', icon: ICON.mail, words: 'final preview newsletter' });
    list.push({ group: 'Actions', label: 'Preview on a phone', href: '/newsletter/preview?device=mobile', icon: ICON.phone, words: 'mobile newsletter' });
    list.push({ group: 'Actions', label: dark ? 'Switch to the light theme' : 'Switch to the dark theme', run: toggleTheme, icon: dark ? ICON.sun : ICON.moon, hint: 'T', words: 'theme mode night' });
    list.push({ group: 'Actions', label: 'Theme: follow my device', run: function () { setTheme('auto'); }, icon: ICON.monitor, words: 'theme auto system' });
    list.push({ group: 'Actions', label: 'Keyboard shortcuts', run: openShortcuts, icon: ICON.keyboard, hint: '?', words: 'keys help' });
    list.push({
      group: 'Actions',
      label: 'Log out',
      icon: ICON.logout,
      words: 'sign out exit',
      run: function () {
        var f = $('[data-logout]');
        if (f) f.submit();
      },
    });
    return list;
  }

  function matches(cmd, q) {
    if (!q) return true;
    return (cmd.label + ' ' + (cmd.words || '') + ' ' + cmd.group).toLowerCase().indexOf(q) !== -1;
  }

  // Text with the matched part marked - built from text nodes, never HTML,
  // since titles come from what people typed.
  function marked(text, q) {
    var frag = document.createDocumentFragment();
    var i = q ? text.toLowerCase().indexOf(q) : -1;
    if (i === -1) {
      frag.appendChild(document.createTextNode(text));
      return frag;
    }
    frag.appendChild(document.createTextNode(text.slice(0, i)));
    var m = document.createElement('mark');
    m.textContent = text.slice(i, i + q.length);
    frag.appendChild(m);
    frag.appendChild(document.createTextNode(text.slice(i + q.length)));
    return frag;
  }

  function render() {
    var q = pInput.value.trim().toLowerCase();
    var local = commands().filter(function (c) { return matches(c, q); });
    if (q) local = local.slice(0, 8);
    // Results of an earlier query stay only while they still fit what is typed.
    var found = remoteFor === q ? remote : remote.filter(function (c) { return matches(c, q); });
    var all = local.concat(found);
    pList.textContent = '';
    rendered = [];
    var group = null;
    all.forEach(function (cmd) {
      if (cmd.group !== group) {
        group = cmd.group;
        var g = document.createElement('li');
        g.className = 'palette-group';
        g.setAttribute('role', 'presentation');
        g.textContent = group;
        pList.appendChild(g);
      }
      var li = document.createElement('li');
      li.className = 'palette-item';
      li.setAttribute('role', 'option');
      li.id = 'pi-' + rendered.length;
      var ico = document.createElement('span');
      ico.className = 'pi-ico';
      ico.innerHTML = cmd.iconHtml || svg(cmd.icon || ICON.search);
      var text = document.createElement('span');
      text.className = 'pi-text';
      var strong = document.createElement('strong');
      strong.appendChild(marked(cmd.label, q));
      text.appendChild(strong);
      if (cmd.meta) {
        var small = document.createElement('small');
        small.textContent = cmd.meta;
        text.appendChild(small);
      }
      li.appendChild(ico);
      li.appendChild(text);
      if (cmd.hint) {
        var hint = document.createElement('span');
        hint.className = 'pi-hint';
        hint.textContent = cmd.hint;
        li.appendChild(hint);
      }
      var index = rendered.length;
      li.addEventListener('mousemove', function () { if (activeIndex !== index) setActive(index); });
      li.addEventListener('click', function (e) { runCommand(cmd, e.metaKey || e.ctrlKey); });
      pList.appendChild(li);
      rendered.push({ el: li, cmd: cmd });
    });
    if (!rendered.length) {
      var empty = document.createElement('li');
      empty.className = 'palette-empty';
      empty.textContent =
        q.length < 2 ? 'Nothing matches.' : remoteFor === q ? 'Nothing found for "' + pInput.value.trim() + '".' : 'Searching for "' + pInput.value.trim() + '"…';
      pList.appendChild(empty);
    }
    setActive(Math.min(activeIndex, Math.max(0, rendered.length - 1)));
  }

  function setActive(i) {
    activeIndex = i;
    rendered.forEach(function (r, n) {
      var on = n === i;
      r.el.classList.toggle('is-on', on);
      r.el.setAttribute('aria-selected', on ? 'true' : 'false');
      if (on) {
        pInput.setAttribute('aria-activedescendant', r.el.id);
        r.el.scrollIntoView({ block: 'nearest' });
      }
    });
  }

  function runCommand(cmd, newTab) {
    if (cmd.run) {
      closePalette();
      cmd.run();
      return;
    }
    if (cmd.href) {
      if (newTab) window.open(cmd.href, '_blank', 'noopener');
      else window.location.href = cmd.href;
    }
  }

  var remoteFor = null;
  function searchRemote() {
    var q = pInput.value.trim();
    clearTimeout(searchTimer);
    searchTimer = null;
    if (q.length < 2) {
      remote = [];
      remoteFor = null;
      return;
    }
    var seq = ++searchSeq;
    searchTimer = setTimeout(function () {
      searchTimer = null;
      fetch('/api/search?q=' + encodeURIComponent(q), { credentials: 'same-origin', headers: { Accept: 'application/json' } })
        .then(function (r) { return r.ok ? r.json() : { results: [] }; })
        .then(function (data) {
          if (seq !== searchSeq) return;
          var names = { story: 'Stories', event: 'Events', person: 'People' };
          remote = (data.results || []).map(function (r) {
            return { group: names[r.type] || 'Results', label: r.title, meta: r.meta, href: r.href, icon: ICON[r.type] || ICON.search, words: r.meta };
          });
          remoteFor = q.toLowerCase();
          render();
        })
        .catch(function () {
          if (seq !== searchSeq) return;
          remote = [];
          remoteFor = q.toLowerCase();
          render();
        });
    }, 160);
  }

  function openPalette() {
    if (!palette) return;
    closeDrawer();
    lastFocus = document.activeElement;
    palette.hidden = false;
    pInput.value = '';
    remote = [];
    remoteFor = null;
    activeIndex = 0;
    render();
    setTimeout(function () { pInput.focus(); }, 10);
  }
  function closePalette() {
    // Let go of the field first: a focused input inside a dialog that has
    // just been hidden would otherwise keep swallowing the shortcut keys.
    var inside = document.activeElement && document.activeElement.closest && document.activeElement.closest('.palette');
    if (inside) document.activeElement.blur();
    $$('.palette').forEach(function (p) { p.hidden = true; });
    if (lastFocus && lastFocus !== document.body && lastFocus.focus && !lastFocus.closest('.palette')) lastFocus.focus({ preventScroll: true });
  }
  if (palette) {
    pInput.addEventListener('input', function () {
      activeIndex = 0;
      searchRemote();
      render();
    });
    pInput.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (rendered.length) setActive((activeIndex + 1) % rendered.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (rendered.length) setActive((activeIndex - 1 + rendered.length) % rendered.length);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        var r = rendered[activeIndex];
        if (r) runCommand(r.cmd, e.metaKey || e.ctrlKey);
      }
    });
  }
  document.addEventListener('click', function (e) {
    if (!e.target.closest) return;
    if (e.target.closest('[data-open-palette]')) openPalette();
    else if (e.target.closest('[data-close-palette]')) closePalette();
  });

  /* ---------------- keyboard shortcuts ---------------- */
  var shortcuts = $('#shortcuts');
  function openShortcuts() {
    if (!shortcuts) return;
    var dl = $('#shortcut-list');
    dl.textContent = '';
    var rows = [[isMac ? '⌘ K' : 'Ctrl K', 'Search or jump anywhere'], ['/', 'Search or jump anywhere']];
    $$('.side-nav .nav-link').forEach(function (a) {
      var key = a.getAttribute('data-key');
      if (key) rows.push(['G ' + key.toUpperCase(), 'Go to ' + ($('.nav-text', a) || a).textContent.trim()]);
    });
    rows.push(['C', 'Write a news story'], ['T', 'Light / dark theme'], ['?', 'This list'], ['Esc', 'Close a dialog or the menu']);
    rows.forEach(function (row) {
      var dt = document.createElement('dt');
      row[0].split(' ').forEach(function (k) {
        var kbd = document.createElement('kbd');
        kbd.textContent = k;
        dt.appendChild(kbd);
        dt.appendChild(document.createTextNode(' '));
      });
      var dd = document.createElement('dd');
      dd.textContent = row[1];
      dl.appendChild(dt);
      dl.appendChild(dd);
    });
    lastFocus = document.activeElement;
    palette.hidden = true;
    shortcuts.hidden = false;
    var close = $('.icon-btn', shortcuts);
    if (close) close.focus();
  }

  var gPending = 0;
  document.addEventListener('keydown', function (e) {
    var k = e.key;
    if ((e.metaKey || e.ctrlKey) && !e.altKey && (k === 'k' || k === 'K')) {
      e.preventDefault();
      if (palette && palette.hidden) openPalette();
      else closePalette();
      return;
    }
    if (k === 'Escape') {
      if ((palette && !palette.hidden) || (shortcuts && !shortcuts.hidden)) {
        e.preventDefault();
        closePalette();
      } else if (root.classList.contains('drawer-open')) {
        closeDrawer();
      }
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
    if ((palette && !palette.hidden) || (shortcuts && !shortcuts.hidden)) return;
    if (gPending && Date.now() - gPending < 1300) {
      gPending = 0;
      var link = $('.side-nav .nav-link[data-key="' + k.toLowerCase() + '"]');
      if (link) {
        e.preventDefault();
        window.location.href = link.getAttribute('href');
      }
      return;
    }
    if (k === 'g' || k === 'G') {
      gPending = Date.now();
    } else if (k === '/') {
      e.preventDefault();
      openPalette();
    } else if (k === '?') {
      e.preventDefault();
      openShortcuts();
    } else if (k === 'c' || k === 'C') {
      if (palette) window.location.href = '/news/new';
    } else if (k === 't' || k === 'T') {
      if (palette) toggleTheme();
    }
  });

  /* ---------------- forms: busy buttons & unsaved changes ---------------- */
  var dirty = [];
  function guarded(form) {
    if (!form || form.hasAttribute('data-no-guard') || (form.getAttribute('method') || '').toLowerCase() !== 'post') return false;
    if (form.querySelector('textarea')) return true;
    return form.querySelectorAll('input[type="text"], input[type="email"], input[type="url"], input[type="date"], input[type="time"], input[type="number"]').length >= 3;
  }
  function noteChange(e) {
    var el = e.target;
    if (!el || !el.form || (el.closest && el.closest('[data-no-guard]'))) return;
    if (guarded(el.form) && dirty.indexOf(el.form) === -1) dirty.push(el.form);
  }
  document.addEventListener('input', noteChange, true);
  document.addEventListener('change', noteChange, true);
  // Forms some pages submit from code (form.submit() fires no submit event)
  // leave just like a clicked button does.
  var nativeSubmit = HTMLFormElement.prototype.submit;
  HTMLFormElement.prototype.submit = function () {
    dirty = [];
    return nativeSubmit.apply(this, arguments);
  };
  window.addEventListener('beforeunload', function (e) {
    if (dirty.length) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  // Runs after admin.js's confirmation prompt (registered first): a form
  // whose confirm was declined arrives here already cancelled.
  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (e.defaultPrevented) return;
    dirty = [];
    if (form.getAttribute('target') === '_blank' || form.hasAttribute('data-no-busy') || form.hasAttribute('data-logout')) return;
    if (form.getAttribute('data-busy') === '1') {
      e.preventDefault();
      return;
    }
    form.setAttribute('data-busy', '1');
    var btn = e.submitter || $('button[type="submit"], button:not([type])', form);
    if (btn && btn.classList && btn.classList.contains('btn')) btn.classList.add('is-busy');
    // Photos can take a while on school Wi-Fi: say so, and keep the button
    // busy for the whole upload - a second press would start it all over.
    var picked = $$('input[type="file"]', form).reduce(function (all, i) {
      return all.concat(Array.prototype.slice.call(i.files || []));
    }, []);
    var note = null;
    if (picked.length && btn) {
      var bytes = picked.reduce(function (sum, f) { return sum + f.size; }, 0);
      note = document.createElement('p');
      note.className = 'busy-note muted';
      note.setAttribute('role', 'status');
      note.textContent = 'Uploading ' + (picked.length === 1 ? 'the photo' : picked.length + ' photos') + ' (' + size(bytes) + ') - this can take a minute on a slow connection. Please keep this page open.';
      (btn.closest('.btn-row') || btn).insertAdjacentElement('afterend', note);
    }
    setTimeout(function () {
      form.removeAttribute('data-busy');
      if (btn && btn.classList) btn.classList.remove('is-busy');
      if (note) note.remove();
    }, picked.length ? 180000 : 8000);
  });
  window.addEventListener('pageshow', function (e) {
    if (!e.persisted) return;
    $$('form[data-busy]').forEach(function (f) { f.removeAttribute('data-busy'); });
    $$('.btn.is-busy').forEach(function (b) { b.classList.remove('is-busy'); });
    $$('.busy-note').forEach(function (n) { n.remove(); });
  });

  /* ---------------- character counters ---------------- */
  function addCounter(el) {
    var max = parseInt(el.getAttribute('maxlength'), 10);
    if (!max || max < 40 || el.hasAttribute('data-word-limit') || !el.parentElement || el.parentElement.tagName !== 'LABEL' || el.closest('.inline-form, td, .palette, .table-tools, [data-no-counter]')) return;
    var c = document.createElement('span');
    c.className = 'char-count';
    c.setAttribute('aria-hidden', 'true');
    el.insertAdjacentElement('afterend', c);
    function update() {
      var n = el.value.length;
      c.textContent = n + ' / ' + max;
      c.classList.toggle('is-near', n >= max * 0.85 && n < max);
      c.classList.toggle('is-full', n >= max);
      c.classList.toggle('is-shown', document.activeElement === el || n >= max * 0.85);
    }
    el.addEventListener('input', update);
    el.addEventListener('focus', update);
    el.addEventListener('blur', update);
    update();
  }

  /* ---------------- photo drop zones ---------------- */
  function kinds(accept) {
    if (!accept || accept === 'image/*') return accept ? 'Any photo' : 'Any file';
    var names = accept.split(',').map(function (t) {
      t = t.trim().toLowerCase();
      return { 'image/jpeg': 'JPEG', 'image/png': 'PNG', 'image/webp': 'WebP', 'image/gif': 'GIF', '.csv': 'CSV', 'text/csv': 'CSV', 'text/plain': 'text' }[t] || '';
    }).filter(function (n, i, all) { return n && all.indexOf(n) === i; });
    return names.length ? names.slice(0, -1).join(', ') + (names.length > 1 ? ' or ' : '') + names[names.length - 1] : 'Any file';
  }
  function size(bytes) {
    return bytes > 1048576 ? (bytes / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB';
  }
  function addDropzone(input) {
    if (input.closest('td, .inline-form, .dropzone, [data-no-dropzone]') || input.style.maxWidth) return;
    var photo = /image/.test(input.accept || '');
    var zone = document.createElement('div');
    zone.className = 'dropzone';
    zone.innerHTML =
      '<span class="dropzone-ico">' + svg(ICON.upload) + '</span>' +
      '<span class="dropzone-text"><strong></strong><span></span></span><span class="dropzone-thumbs"></span>';
    var title = $('strong', zone);
    var sub = $('.dropzone-text > span', zone);
    var thumbs = $('.dropzone-thumbs', zone);
    var idleTitle = photo ? (input.multiple ? 'Drop photos here, or click to choose' : 'Drop a photo here, or click to choose') : 'Drop a file here, or click to choose';
    var idleSub = kinds(input.accept);
    function show() {
      var files = Array.prototype.slice.call(input.files || []);
      thumbs.textContent = '';
      if (!files.length) {
        title.textContent = idleTitle;
        sub.textContent = idleSub;
        return;
      }
      var total = files.reduce(function (sum, f) { return sum + f.size; }, 0);
      title.textContent = files.length === 1 ? files[0].name : files.length + ' files chosen';
      sub.textContent = size(total) + ' · click to change';
      files.slice(0, 4).forEach(function (f) {
        if (!/^image\//.test(f.type) || f.size > 25 * 1048576) return;
        var reader = new FileReader();
        reader.onload = function () {
          var img = document.createElement('img');
          img.alt = '';
          img.src = reader.result;
          thumbs.appendChild(img);
        };
        reader.readAsDataURL(f);
      });
      if (files.length > 4) {
        var more = document.createElement('span');
        more.textContent = '+' + (files.length - 4);
        thumbs.appendChild(more);
      }
    }
    input.parentNode.insertBefore(zone, input);
    zone.appendChild(input);
    input.addEventListener('dragenter', function () { zone.classList.add('is-over'); });
    input.addEventListener('dragleave', function () { zone.classList.remove('is-over'); });
    input.addEventListener('drop', function () { zone.classList.remove('is-over'); });
    input.addEventListener('change', show);
    show();
  }

  /* ---------------- wide tables ---------------- */
  // Every table scrolls inside its own box, so the page never scrolls
  // sideways, and its row buttons stay pinned at the box's right edge (see
  // td.row-actions in admin.css). The box notes when part of a row is
  // hidden under them, which draws a soft edge.
  function addTableScroll(table) {
    var box = table.parentElement;
    if (!box) return;
    if (!box.classList.contains('table-scroll')) {
      box = document.createElement('div');
      box.className = 'table-scroll';
      table.parentNode.insertBefore(box, table);
      box.appendChild(table);
    }
    function edge() {
      var more = box.scrollWidth > box.clientWidth + 1 && box.scrollLeft + box.clientWidth < box.scrollWidth - 1;
      box.classList.toggle('is-scrolling', more);
    }
    box.addEventListener('scroll', edge, { passive: true });
    if (window.ResizeObserver) new ResizeObserver(edge).observe(table);
    window.addEventListener('resize', edge);
    edge();
  }

  /* ---------------- quick filter on long tables ---------------- */
  function addTableFilter(table) {
    var body = table.tBodies && table.tBodies[0];
    if (!body || table.hasAttribute('data-no-filter')) return;
    var rows = Array.prototype.slice.call(body.rows);
    if (rows.length < 8) return;
    var anchor = table.closest('.table-scroll') || table;
    var tools = document.createElement('div');
    tools.className = 'table-tools';
    tools.setAttribute('data-no-guard', '');
    tools.innerHTML = '<div class="table-filter">' + svg(ICON.search) + '<input type="search" aria-label="Filter the rows" autocomplete="off"></div><span class="table-count"></span>';
    var input = $('input', tools);
    var count = $('.table-count', tools);
    input.placeholder = 'Filter ' + rows.length + ' rows…';
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') e.preventDefault();
    });
    input.addEventListener('input', function () {
      var q = input.value.trim().toLowerCase();
      var shown = 0;
      rows.forEach(function (r) {
        var hit = !q || r.textContent.toLowerCase().indexOf(q) !== -1;
        r.hidden = !hit;
        if (hit) shown++;
      });
      count.textContent = q ? shown + ' of ' + rows.length : '';
    });
    anchor.parentNode.insertBefore(tools, anchor);
  }

  /* ---------------- section links on long pages ---------------- */
  function slug(text) {
    return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'section';
  }
  function addSectionLinks() {
    if (document.body.getAttribute('data-path') !== '/settings') return;
    var heads = $$('main .card > h2, main .card > .card-head-row > h2');
    if (heads.length < 4) return;
    var nav = document.createElement('nav');
    nav.className = 'toc';
    nav.setAttribute('aria-label', 'On this page');
    var links = [];
    heads.forEach(function (h) {
      var card = h.closest('.card');
      var target = card && card.id && (card.firstElementChild === h || card.firstElementChild === h.parentNode) ? card : h;
      if (!target.id) target.id = slug(h.textContent);
      target.setAttribute('data-toc-target', '');
      var a = document.createElement('a');
      a.href = '#' + target.id;
      a.textContent = h.textContent.trim();
      nav.appendChild(a);
      links.push({ a: a, target: target });
    });
    var head = $('main .page-head');
    if (head) head.insertAdjacentElement('afterend', nav);
    // The section whose heading last passed under the bar is the one being read.
    var ticking = false;
    function spy() {
      ticking = false;
      var line = (nav.getBoundingClientRect().bottom || 0) + 24;
      var current = links[0];
      var best = -Infinity;
      links.forEach(function (l) {
        var top = l.target.getBoundingClientRect().top;
        if (top <= line && top > best) {
          best = top;
          current = l;
        }
      });
      links.forEach(function (l) { l.a.classList.toggle('is-on', l === current); });
      if (current) nav.scrollLeft = Math.max(0, current.a.offsetLeft - 40);
    }
    window.addEventListener('scroll', function () {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(spy);
      }
    }, { passive: true });
    spy();
  }

  /* ---------------- start ---------------- */
  function start() {
    $$('[data-mod-key]').forEach(function (k) { k.textContent = isMac ? '⌘K' : 'Ctrl K'; });
    tickCountdowns();
    if ($('[data-countdown]')) setInterval(tickCountdowns, $('[data-cd-s]') ? 1000 : 30000);
    $$('main input[maxlength], main textarea[maxlength]').forEach(addCounter);
    $$('main input[type="file"]').forEach(addDropzone);
    $$('main .table').forEach(addTableScroll);
    $$('main .table').forEach(addTableFilter);
    addSectionLinks();
    $$('main .alert-ok').forEach(function (a) {
      if (a.closest('.page-head') || a.querySelector('.alert-close')) return;
      var x = document.createElement('button');
      x.type = 'button';
      x.className = 'alert-close';
      x.setAttribute('aria-label', 'Dismiss');
      x.textContent = '×';
      x.addEventListener('click', function () { a.remove(); });
      a.appendChild(x);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
