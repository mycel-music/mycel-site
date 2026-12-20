-- A busy artist site, two years in. Run with sqlite3 on the local D1 file while the site is stopped.
PRAGMA foreign_keys=OFF;
BEGIN;
-- as a site from before the indexes: they are made by the first request after the update (makeIndexes)
DROP INDEX IF EXISTS downloads_created; DROP INDEX IF EXISTS listens_created; DROP INDEX IF EXISTS throttle_t; DROP INDEX IF EXISTS orders_status;
DROP INDEX IF EXISTS orders_paid; DROP INDEX IF EXISTS users_role; DROP INDEX IF EXISTS users_fan; DROP INDEX IF EXISTS subscribers_created;
DROP INDEX IF EXISTS subscribers_token; DROP INDEX IF EXISTS subscribers_status; DROP INDEX IF EXISTS shares_by; DROP INDEX IF EXISTS feedback_created; DELETE FROM settings WHERE k='indexes';
CREATE TEMP TABLE n(i INTEGER PRIMARY KEY);
WITH RECURSIVE c(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM c WHERE i < 100000) INSERT INTO n SELECT i FROM c;
CREATE TEMP TABLE k(now REAL); INSERT INTO k VALUES (unixepoch());

INSERT INTO playlists(id, slug, title, kind, artist, date, visibility, download, created, updated, price)
  SELECT printf('pl%02d', i), printf('release-%02d', i), printf('Release %d', i), 'release', 'Test Artist',
         date('now', printf('-%d days', (40-i)*18)), 'public', 'buy', (SELECT now FROM k) - (40-i)*18*86400, (SELECT now FROM k) - (40-i)*18*86400, 700
  FROM n WHERE i <= 40;
INSERT INTO tracks(id, title, artist, duration, codec, lossless, bits, rate, flac_size, flac_crc, mp3_size, mp3_crc, plays, created, updated, sale, price, peaks)
  SELECT printf('tr%04d', i), printf('Track %d', i), 'Test Artist', 180 + (i*37)%240, 'flac', 1, 16, 44100, 30000000, i, 8000000, i, (i*97)%3000,
         (SELECT now FROM k) - (300-i)*2*86400, (SELECT now FROM k) - (300-i)*2*86400, 1, 100, '[' || substr(replace(hex(zeroblob(200)), '00', '5,'), 1, 799) || '5]'
  FROM n WHERE i <= 300;
INSERT INTO playlist_tracks(playlist_id, track_id, pos) SELECT printf('pl%02d', (i-1)/8 + 1), printf('tr%04d', i), (i-1)%8 FROM n WHERE i <= 300 AND (i-1)/8 + 1 <= 40;

-- 100,000 plays over two years, more of them lately; 15% through private links, 3% by team members
INSERT INTO shares(token, playlist_id, label, download, hits, created) SELECT printf('share%03d', i), printf('pl%02d', (i%40)+1), printf('Link %d', i), 0, i*3, (SELECT now FROM k) - i*3*86400 FROM n WHERE i <= 200;
INSERT INTO listens(id, playlist_id, track_id, share, seconds, maxpos, dur, done, created, updated)
  SELECT printf('ls%09d', i), printf('pl%02d', (tr-1)/8 + 1), printf('tr%04d', tr),
         CASE WHEN i%100 < 15 THEN printf('share%03d', (i%200)+1) WHEN i%100 < 18 THEN printf('u:team%02d', i%10) ELSE '' END,
         30 + i%200, 60 + i%200, 240, (i%3 = 0), t, t + 60
  FROM (SELECT i, ((i*7919) % 296) + 1 AS tr, (SELECT now FROM k) - (100000 - i) * 0.0063 * 86400 * (1 + (100000-i)/100000.0) AS t FROM n);

INSERT INTO users(id, email, name, role, color, created, last)
  SELECT printf('team%02d', i), printf('team%02d@example.test', i), printf('Team %d', i), 'collaborator', '#888888', (SELECT now FROM k) - 400*86400, (SELECT now FROM k) - i*86400 FROM n WHERE i <= 10;
INSERT INTO users(id, email, name, role, color, created, last, fan_until)
  SELECT printf('fan%04d', i), printf('fan%04d@example.test', i), printf('Fan %d', i), 'superfan', '', (SELECT now FROM k) - i*86400, (SELECT now FROM k) - i*3600, (SELECT now FROM k) + (i%2*2-1)*100*86400 FROM n WHERE i <= 500;
INSERT INTO sessions(token, created, user_id, ua) SELECT printf('sess%05d', i), (SELECT now FROM k) - i*3600, printf('fan%04d', (i%500)+1), 'Safari on iPhone' FROM n WHERE i <= 1000;

-- 5,000 orders: mostly paid live releases and tracks, some carts, tips and passes
INSERT INTO orders(token, paypal_id, status, env, kind, playlist_id, track_id, title, tier, cents, currency, email, name, country, capture_id, dl, created, paid, expires, provider, own, user_id)
  SELECT printf('ord%06d', i), printf('PP%06d', i), CASE WHEN i%20 = 0 THEN 'new' ELSE 'paid' END, 'live',
         CASE i%10 WHEN 0 THEN 'cart' WHEN 1 THEN 'track' WHEN 2 THEN 'track' WHEN 3 THEN 'tip' WHEN 4 THEN 'pass' ELSE 'release' END,
         printf('pl%02d', (i%40)+1), CASE WHEN i%10 IN (1,2) THEN printf('tr%04d', (i%296)+1) ELSE NULL END, printf('Release %d', (i%40)+1), 'digital',
         700, 'EUR', printf('buyer%05d@example.test', i%3000), printf('Buyer %d', i), 'DE', printf('CAP%06d', i), '{}',
         (SELECT now FROM k) - (5000-i)*0.146*86400, (SELECT now FROM k) - (5000-i)*0.146*86400, (SELECT now FROM k) + 365*86400, 'paypal', 0,
         CASE WHEN i%10 = 4 THEN printf('fan%04d', (i%500)+1) ELSE NULL END
  FROM n WHERE i <= 5000;

INSERT INTO subscribers(email, status, token, source, created, confirmed)
  SELECT printf('sub%05d@example.test', i), CASE WHEN i%10 = 0 THEN 'pending' WHEN i%25 = 1 THEN 'unsubscribed' ELSE 'confirmed' END, printf('subtok%05d', i), 'footer',
         (SELECT now FROM k) - (5000-i)*0.146*86400, (SELECT now FROM k) - (5000-i)*0.146*86400 FROM n WHERE i <= 5000;

INSERT INTO downloads(track_id, playlist_id, email, fmt, via, created)
  SELECT printf('tr%04d', (i%296)+1), printf('pl%02d', (i%40)+1), printf('buyer%05d@example.test', i%3000), CASE WHEN i%2 THEN 'flac' ELSE 'mp3' END, 'order', (SELECT now FROM k) - (20000-i)*0.0365*86400 FROM n WHERE i <= 20000;
INSERT INTO feedback(playlist_id, track_id, email, name, text, created) SELECT printf('pl%02d', (i%40)+1), printf('tr%04d', (i%296)+1), printf('f%04d@example.test', i), 'Someone', 'Lovely.', (SELECT now FROM k) - i*0.3*86400 FROM n WHERE i <= 2000;
INSERT INTO votes(playlist_id, track_id, voter, v, updated) SELECT printf('pl%02d', (i%40)+1), printf('tr%04d', (i%296)+1), printf('s:share%03d', (i%200)+1), 'up', (SELECT now FROM k) - i*3600 FROM n WHERE i <= 3000;
INSERT INTO fan_msgs(playlist_id, track_id, user_id, aud, text, created) SELECT printf('pl%02d', (i%40)+1), '', printf('fan%04d', (i%500)+1), 'fans', 'Hello', (SELECT now FROM k) - i*3600 FROM n WHERE i <= 2000;
INSERT INTO supporters(playlist_id, email, name, text, created, updated) SELECT printf('pl%02d', (i%40)+1), printf('buyer%05d@example.test', i), printf('Buyer %d', i), 'Great', (SELECT now FROM k) - i*86400, (SELECT now FROM k) - i*86400 FROM n WHERE i <= 600;
INSERT INTO share_devs(token, dev, first, last) SELECT printf('share%03d', (i%200)+1), printf('dev%05d', i), (SELECT now FROM k) - i*3600, (SELECT now FROM k) - i*600 FROM n WHERE i <= 1500;
-- QR scans: 5 stickers, two years of days
INSERT INTO scans(day, tag, n) SELECT date('now', printf('-%d days', i/5)), printf('tag%d', i%5), 1 + i%7 FROM n WHERE i <= 3650;
-- a day of form sends kept for bot protection
INSERT INTO throttle(k, t) SELECT printf('%016x', i%800), (SELECT now FROM k) - (i%86000) FROM n WHERE i <= 3000;
INSERT INTO shows(date, venue, city) SELECT date('now', printf('%+d days', i*7-300)), printf('Place %d', i), 'Town' FROM n WHERE i <= 60;
-- a site that has been set up: every setting saved once (each request used to read all of them)
INSERT OR IGNORE INTO settings(k, v) VALUES ('aliases', ''), ('genres', ''), ('credit_name', ''), ('credit_url', ''), ('bio', ''), ('contact', ''), ('socials', '[]'), ('donation_url', ''), ('donation_note', ''), ('legal_name', ''), ('legal_address', ''), ('legal_email', ''), ('analytics_token', ''), ('contact_name', ''), ('turnstile_site_key', ''), ('shop_env', 'sandbox'), ('shop_track_price', ''), ('shop_tax_note', ''), ('shop_home_buy', 'off'), ('shop_lossless', 'extra'), ('shop_cart', 'on'), ('tip_after', '5'), ('tip_title', ''), ('tip_text', ''), ('tip_amounts', ''), ('fan_price', ''), ('fan_text', ''), ('look_preset', 'original'), ('look_accent', 'ember'), ('look_mine', ''), ('look_back', 'none'), ('look_back_v', ''), ('look_type', 'swiss'), ('look_order', ''), ('look_hidden', ''), ('look_dim', '14'), ('look_custom', ''), ('look_themes', ''), ('look_design', ''), ('look_key', ''), ('look_design_was', ''), ('home_pick', ''), ('keep_originals', 'off'), ('words', 'off'), ('first_steps', ''), ('adm_menu', 'fold'), ('intro', ''), ('why', 'on'), ('mod_superfan', 'on'), ('mod_team', 'on'), ('mod_promo', 'on'), ('mod_chat', 'on'), ('mod_qr', 'on');
COMMIT;
