"""Who-sees-what check. Run it against the LOCAL dev server before changing anything about access:

    python3 tools/access_test.py [slug] [admin-session-cookie]

It takes one playlist (default: first-release), switches it through every visibility and asks, as seven different
people, for the playlist and for a stream of its first track. Every answer is compared with what should happen.
It makes its own private links, a team member with and without access and a superfan, and removes them afterwards.
Then it checks whose name a play, a chat message and a vote get: a signed-in team member must never
become the person a remembered link was made for. Its test plays stay in the local database.
The upload routes may only be used by the owner's own browser: their session and X-Site: 1, never a key.
The page's look (colours, background picture, order of sections) may only be changed by the owner's own browser.
Set SITE to test another local address, and TOKEN to its ADMIN_TOKEN to check that the key alone is refused too.
Needs mail to be off (local), because sign-in links are then returned instead of mailed.
"""
import json, os, secrets, sys, time, urllib.request, urllib.parse

B = os.environ.get('SITE', 'http://localhost:8787')
SLUG = sys.argv[1] if len(sys.argv) > 1 else 'first-release'
ADM = sys.argv[2] if len(sys.argv) > 2 else 'localtestsession01'


def call(path, body=None, ck=None, method=None, headers=None):
    h = {'X-Site': '1', 'content-type': 'application/json', **(headers or {})}
    if ck:
        h['cookie'] = 'site_s=' + ck
    r = urllib.request.Request(B + path, data=json.dumps(body).encode() if body is not None else None, headers=h,
                               method=method or ('POST' if body is not None else 'GET'))
    try:
        with urllib.request.urlopen(r) as f:
            raw, code, hd = f.read(), f.status, f.headers
    except urllib.error.HTTPError as e:
        raw, code, hd = e.read(), e.code, e.headers
    try:
        return code, json.loads(raw), hd
    except Exception:
        return code, raw, hd


def signin(link):
    t = urllib.parse.parse_qs(urllib.parse.urlparse(link).query)['t'][0]
    code, _, hd = call('/api/signin', {'t': t})
    assert code == 200, 'sign-in failed'
    return hd['set-cookie'].split('site_s=')[1].split(';')[0]


def names(pid, tid, guest, team, fan):
    """Whose name it gets, through a link made for someone else (a guest) that the browser still remembers."""
    call('/api/admin/playlist/' + pid, {'visibility': 'private'}, ADM)
    bad = 0
    own = call('/api/admin/share', {'playlist': pid, 'label': 'team-in', 'download': 1}, ADM)[1]['token']
    people = [('guest, not signed in', None, guest, 'test valid'), ('superfan', fan, guest, 'test valid'),
              ('team, has access', team['team, has access'][0], guest, 'team-in'),
              ('team, no access', team['team, no access'][0], guest, 'team-out'),
              ('team, own link', team['team, has access'][0], own, 'team-in'),
              ('team, no link', team['team, has access'][0], None, 'team-in')]
    print('\nwhose name it gets')
    made = []
    try:
        for who, ck, k, want in people:
            q, got = ('?k=' + k) if k else '', {}
            play = 'test-' + secrets.token_hex(8)
            call('/api/listen' + q, {'id': play, 'slug': SLUG, 'track': tid, 'sec': 30, 'max': 30, 'dur': 300}, ck)
            d = call('/api/admin/plays/' + SLUG, ck=ADM)[1]
            w = d['rows'][-1]['w'] if d['rows'] else None
            got['play'] = d['who'].get(w, {}).get('name', w)
            text = 'test ' + play
            c, m, _ = call('/api/feedback' + q, {'slug': SLUG, 'text': text, 'chat': 1}, ck)
            th = call('/api/thread/' + SLUG, ck=ADM)[1]['messages']
            row = next((x for x in th if x['text'] == text), {})
            got['chat'] = row.get('name')
            made += [row['id']] if row.get('id') else []
            mine = [x for x in call('/api/thread/' + SLUG + q, ck=ck)[1].get('messages', []) if x['text'] == text]
            got['edit'] = want if mine and mine[0]['mine'] else 'cannot edit it'
            before = {x['who'] for x in call('/api/thread/' + SLUG, ck=ADM)[1]['votes'] if x['track_id'] == tid}
            call('/api/vote' + q, {'slug': SLUG, 'track': tid, 'v': 'in'}, ck)
            after = {x['who'] for x in call('/api/thread/' + SLUG, ck=ADM)[1]['votes'] if x['track_id'] == tid}
            got['vote'] = next(iter(after - before), 'no new vote')
            call('/api/vote' + q, {'slug': SLUG, 'track': tid, 'v': ''}, ck)
            wrong = {a: b for a, b in got.items() if b != want}
            bad += len(wrong)
            print(f"  {'ok  ' if not wrong else 'FAIL'} {who:21} should be {want:10}", ' '.join(f'{a}: {b};' for a, b in got.items()))
    finally:
        for m in made:
            call(f'/api/admin/feedback/{m}', method='DELETE', ck=ADM)
        call('/api/admin/share/' + own, method='DELETE', ck=ADM)
    return bad


def uploads(people):
    """Uploading: every route refuses everyone but the owner's browser. Returns how many answers were wrong."""
    key = 'audio/access-test.mp3'
    routes = [('GET', 'known', None), ('PUT', f'put?key={key}', {'x': 1}), ('POST', f'mpu/create?key={key}', {}), ('PUT', f'mpu/part?key={key}&uploadId=x&n=1', {'x': 1}),
              ('POST', f'mpu/complete?key={key}&uploadId=x', {'parts': []}), ('POST', f'mpu/abort?key={key}&uploadId=x', {}), ('POST', 'track', {'id': 'access-test'})]
    tries = [(name, ck, {}) for name, ck in people]
    tries += [('owner, no X-Site', ADM, {'X-Site': ''}),
              ('owner, from another site', ADM, {'Sec-Fetch-Site': 'cross-site'}), ('owner, from a sister site', ADM, {'Sec-Fetch-Site': 'same-site'}),
              ('owner, typed in directly', ADM, {'Sec-Fetch-Site': 'none'}), ('owner, with a key', ADM, {'Authorization': 'Bearer nonsense'}),
              ('an old or made-up session', 'nosuchsession', {})]
    if os.environ.get('TOKEN'):
        tries += [('the right key, no session', None, {'Authorization': 'Bearer ' + os.environ['TOKEN']}), ('the right key and the owner', ADM, {'Authorization': 'Bearer ' + os.environ['TOKEN']})]
    bad = 0
    print('\nuploading')
    for name, ck, headers in tries:
        got = [call('/api/admin/upload/' + path, body, ck, method, headers)[0] for method, path, body in routes]
        fine = all(g in (401, 403) for g in got)
        bad += not fine
        print(f"  {'ok  ' if fine else 'FAIL'} {name:29} {got}")
    big = 10 * 1024 * 1024 + 1
    for name, want, path, method, body in (('owner', 200, 'known', 'GET', None), ('owner, a brand file', 400, 'put?key=brand/og.png', 'PUT', {'x': 1}), ('owner, a cover in parts', 400, 'mpu/create?key=covers/abcdef.jpg', 'POST', {}),
                                           ('owner, another path', 400, 'put?key=originals/../x.wav', 'PUT', {'x': 1}), ('owner, too large', 413, 'put?key=' + key, 'PUT', 'x' * big),
                                           ('owner, part 0', 400, f'mpu/part?key={key}&uploadId=x&n=0', 'PUT', {'x': 1}), ('owner, nothing uploaded', 409, 'track', 'POST', {'id': 'access-test'})):
        got = call('/api/admin/upload/' + path, body, ADM, method)[0]
        bad += got != want
        print(f"  {'ok  ' if got == want else 'FAIL'} {name:29} {got}")
    got = [call('/api/tool/' + path, body, ADM, method)[0] for method, path, body in routes]
    bad += any(g != 401 for g in got)
    print(f"  {'ok  ' if all(g == 401 for g in got) else 'FAIL'} {'tool routes, owner session':29} {got}")
    return bad


def look(people):
    """The page's look: only the owner's own browser may change it or add a background picture."""
    tries = [(name, ck, {}) for name, ck in people] + [('owner, no X-Site', ADM, {'X-Site': ''}), ('owner, with a key only', None, {'Authorization': 'Bearer nonsense'}),
                                                       ('an old or made-up session', 'nosuchsession', {})]
    bad = 0
    print('\nthe look')
    before = call('/api/site')[1]['settings'].get('look_preset')
    for name, ck, headers in tries:
        got = [call('/api/admin/settings', {'look_preset': 'mono'}, ck, 'POST', headers)[0], call('/api/admin/look/back', {'x': 1}, ck, 'PUT', headers)[0]]
        fine = all(g in (401, 403) for g in got)
        bad += not fine
        print(f"  {'ok  ' if fine else 'FAIL'} {name:29} {got}")
    after = call('/api/site')[1]['settings']
    same = after.get('look_preset') == before and after.get('look_back') != 'picture'
    bad += not same
    print(f"  {'ok  ' if same else 'FAIL'} {'nothing changed':29} {after.get('look_preset')}")
    for name, want, path, method, body in (('owner, no such preset', 400, 'settings', 'POST', {'look_preset': 'nope'}), ('owner, not a colour', 400, 'settings', 'POST', {'look_mine': '{"light":{"bg":"red"}}'}),
                                           ('owner, not a JPEG', 400, 'look/back', 'PUT', {'x': 1})):
        got = call('/api/admin/' + path, body, ADM, method)[0]
        bad += got != want
        print(f"  {'ok  ' if got == want else 'FAIL'} {name:29} {got}")
    return bad


def main():
    code, p, _ = call('/api/p/' + SLUG, ck=ADM)
    assert code == 200 and p.get('tracks'), 'admin cannot open the playlist: is the dev server running and the admin session valid?'
    pid, tid, before = p['id'], p['tracks'][0]['id'], p['visibility']
    stamp = str(int(time.time()))
    made = {'shares': [], 'users': []}
    try:
        good = call('/api/admin/share', {'playlist': pid, 'label': 'test valid'}, ADM)[1]['token']
        old = call('/api/admin/share', {'playlist': pid, 'label': 'test expired', 'expires': time.time() - 60}, ADM)[1]['token']
        made['shares'] += [good, old]
        role = call('/api/admin/team', None, ADM)[1]['roles'][0]   # any role the site has: the starting set differs between old and new sites
        def member(name, access):
            _, d, _ = call('/api/admin/team', {'email': f'{name}-{stamp}@example.test', 'name': name, 'role': role}, ADM)
            made['users'].append(d['id'])
            if access:
                call('/api/admin/team/' + d['id'], {'access': [pid]}, ADM)
            return signin(d['link'])
        team_in, team_out = member('team-in', True), member('team-out', False)
        _, d, _ = call('/api/admin/fan/new', {'email': f'fan-{stamp}@example.test', 'name': 'fan'}, ADM)
        assert d.get('link'), 'no sign-in link came back: is mail switched on? Run this locally.'
        made['users'].append(d['id'])
        fan = signin(d['link'])

        people = [('visitor', None, ''), ('private link', None, '&k=' + good), ('expired link', None, '&k=' + old),
                  ('team, has access', team_in, ''), ('team, no access', team_out, ''), ('superfan', fan, '')]
        #            visitor link  expired team+ team-  fan
        want = {'private':  [0, 1, 0, 1, 0, 0],
                'unlisted': [1, 1, 1, 1, 1, 1],
                'teaser':   [0, 1, 0, 1, 0, 0],
                'fan':      [0, 1, 0, 1, 0, 1],
                'public':   [1, 1, 1, 1, 1, 1]}
        bad = 0
        for vis, row in want.items():
            assert call('/api/admin/playlist/' + pid, {'visibility': vis}, ADM)[0] == 200
            print(f'\n{vis}')
            for (name, ck, qs), ok in zip(people, row):
                c1, d1, _ = call(f'/api/p/{SLUG}?x=1{qs}', ck=ck)
                tracks = c1 == 200 and len(d1.get('tracks') or []) > 0
                c2 = call(f'/media/s/{tid}?p={SLUG}{qs}', ck=ck, headers={'range': 'bytes=0-1'})[0]
                c3 = call(f'/media/s/{tid}', ck=ck, headers={'range': 'bytes=0-1'})[0]
                c4 = call(f'/api/thread/{SLUG}?x=1{qs}', ck=ck)
                chat = c4[0] == 200 and bool(c4[1].get('team'))
                exp_chat = bool(ok) and name in ('private link', 'team, has access')
                exp_bare = vis == 'public'
                fine = tracks == bool(ok) and (c2 in (200, 206)) == bool(ok) and (c3 in (200, 206)) == exp_bare and chat == exp_chat
                bad += not fine
                print(f"  {'ok  ' if fine else 'FAIL'} {name:17} tracks {'yes' if tracks else 'no ':3}  stream {c2}  stream without playlist {c3}  team chat {'yes' if chat else 'no'}")
        bad += names(pid, tid, good, {'team, has access': (team_in, 'team-in'), 'team, no access': (team_out, 'team-out')}, fan)
        bad += uploads([('visitor', None), ('superfan', fan), ('team, has access', team_in), ('team, no access', team_out)])
        bad += look([('visitor', None), ('superfan', fan), ('team, has access', team_in), ('team, no access', team_out)])
        for path in ('/api/admin/shop', '/api/admin/all', '/api/admin/backup', '/api/admin/subscribers.csv', '/api/team/home'):
            for name, ck in (('visitor', None), ('superfan', fan), ('team, no access', team_out)):
                c = call(path, ck=ck)[0]
                fine = c in (401, 403) or (path == '/api/team/home' and name.startswith('team') and c == 200)
                bad += not fine
                if not fine:
                    print(f'  FAIL {name} got {c} on {path}')
        print('\nadmin pages refuse visitors, superfans and team members:', 'ok' if not bad else 'see above')
        print('\nRESULT:', 'all as expected' if not bad else f'{bad} unexpected answers')
        return bad
    finally:
        call('/api/admin/playlist/' + pid, {'visibility': before}, ADM)
        for t in made['shares']:
            call('/api/admin/share/' + t, method='DELETE', ck=ADM)
        for u in made['users']:
            call('/api/admin/team/' + u, method='DELETE', ck=ADM)


if __name__ == '__main__':
    sys.exit(1 if main() else 0)
