const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cookieSession = require('cookie-session');
const config = require('./config');
const { attachUser, csrfProtection } = require('./auth');

function createApp() {
  const app = express();

  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, '..', 'views'));
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          // The newsletter preview is email HTML with inline styles/images.
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'https:'],
          frameSrc: ["'self'"],
          formAction: ["'self'"],
        },
      },
    })
  );

  app.use(express.urlencoded({ extended: true, limit: '2mb' }));
  // JSON payloads carry downscaled photo data URIs for the article form
  // preview, so the limit is generous; this is an internal staff panel.
  app.use(express.json({ limit: '15mb' }));
  app.use(
    cookieSession({
      name: 'roar.sid',
      secret: config.sessionSecret,
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 14 * 24 * 60 * 60 * 1000,
    })
  );

  app.use(express.static(path.join(__dirname, '..', 'public')));
  // Uploaded photos: filenames are random, and the same files are embedded in
  // the parents' newsletter, so they are served without auth. Email clients
  // load them cross-origin, which helmet's default CORP header would block.
  app.use(
    '/uploads',
    (req, res, next) => {
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      next();
    },
    express.static(config.uploadDir, { maxAge: '7d' })
  );
  // Pictures for emails sent outside the newsletter (assets/email in the
  // repository): fixed addresses that never change, so an email already
  // sent keeps its pictures whatever happens to the uploads later.
  app.use(
    '/email-assets',
    (req, res, next) => {
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      next();
    },
    express.static(path.join(__dirname, '..', 'assets', 'email'), { maxAge: '30d' })
  );

  app.use(attachUser);
  // Learn the public address from real signed-in traffic, so emailed links
  // (invites, reminders) never point at localhost when APP_BASE_URL is unset.
  app.use((req, res, next) => {
    if (req.user) require('./baseurl').rememberBaseUrl(req);
    next();
  });
  app.use(csrfProtection);
  // The page frame: current page, issue countdown, review badge.
  app.use(require('./shell').shellLocals);

  app.use(require('./routes/auth'));
  app.use(require('./routes/search'));
  app.use(require('./routes/dashboard'));
  app.use(require('./routes/events'));
  app.use(require('./routes/menus'));
  app.use(require('./routes/houses'));
  app.use(require('./routes/awards'));
  app.use(require('./routes/news'));
  app.use(require('./routes/principal'));
  app.use(require('./routes/newsletter'));
  app.use(require('./routes/editor'));
  app.use(require('./routes/photos'));
  app.use(require('./routes/users'));
  app.use(require('./routes/settings'));

  app.use((req, res) => res.status(404).render('error', { message: 'Page not found.' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    console.error('[app] Unhandled error:', err);
    if (res.headersSent) return next(err);
    // A full storage volume gets a message that says so (the nightly
    // tidy-up in src/storage.js normally keeps space free).
    if (err.code === 'ENOSPC') {
      return res.status(507).render('error', {
        message:
          "The newsletter server's storage is full, so this could not be saved. Ask the site admin to press \"Tidy up now\" under Settings - Storage, then try again.",
      });
    }
    const message = err.status === 400 || err.expose ? err.message : 'Something went wrong. Please try again.';
    res.status(err.status || 500).render('error', { message });
  });

  return app;
}

module.exports = { createApp };
