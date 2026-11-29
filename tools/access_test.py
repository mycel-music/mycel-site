"""Who-sees-what check. Run it against the LOCAL dev server before changing anything about access:

    python3 tools/access_test.py [slug] [admin-session-cookie]

It takes one playlist (default: first-release), switches it through every visibility and asks, as seven different
people, for the playlist and for a stream of its first track. Every answer is compared with what should happen.
It makes its own private links, a team member with and without access and a superfan, and removes them afterwards.
Then it checks whose name a play, a chat message and a vote get: a signed-in team member must never
become the person a remembered link was made for. Its test plays stay in the local database.
Needs mail to be off (local), because sign-in links are then returned instead of mailed.
"""
import json, secrets, sys, time, urllib.request, urllib.parse

B = 'http://localhost:8787'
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
        def member(name, access):
            _, d, _ = call('/api/admin/team', {'email': f'{name}-{stamp}@example.test', 'name': name, 'role': 'other'}, ADM)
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
