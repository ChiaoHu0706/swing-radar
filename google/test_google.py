# Tests for the Firebase version: who may read what (firestore.rules) and how the daily update stores its data (publish.py).
# Needs the Firestore emulator, nothing goes to a real project:
#   firebase emulators:exec --only firestore --project demo-radar "python3 google/test_google.py"
import base64, contextlib, io, json, os, pathlib, random, sys, tempfile, time, types, urllib.error, urllib.request

HOST = os.environ.get('FIRESTORE_EMULATOR_HOST')
if not HOST:
    raise SystemExit('start this inside the Firestore emulator, see the first lines of this file')
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import publish
from publish import cloud

PROJECT = os.environ.get('GCLOUD_PROJECT') or 'demo-radar'
ROOT = 'http://%s/v1/projects/%s/databases/(default)/documents' % (HOST, PROJECT)
failed = 0


def check(name, ok, detail=''):
    global failed
    failed += not ok
    print(('ok    ' if ok else 'FAIL  ') + name + ('' if ok else '  ' + str(detail)))


# ---------- who may do what ----------
def token(mail, verified=True, provider='google.com'):
    """What a signed-in browser would send. The emulator accepts it without a signature."""
    if mail is None:
        return None
    now = int(time.time())
    b64 = lambda o: base64.urlsafe_b64encode(json.dumps(o).encode()).rstrip(b'=').decode()
    return '%s.%s.' % (b64({'alg': 'none', 'type': 'JWT'}), b64({
        'iss': 'https://securetoken.google.com/' + PROJECT, 'aud': PROJECT, 'sub': 'u-' + mail, 'user_id': 'u-' + mail, 'iat': now, 'auth_time': now, 'exp': now + 3600,
        'email': mail, 'email_verified': verified, 'firebase': {'sign_in_provider': provider, 'identities': {}}}))


def ask(who, method, path, body=None):
    req = urllib.request.Request(ROOT + path, method=method, data=None if body is None else json.dumps(body).encode(), headers={'Content-Type': 'application/json'})
    if who:
        req.add_header('Authorization', 'Bearer ' + who)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code


def rules():
    admin = 'owner'  # skips the rules in the emulator, as the service account does in the real project
    ask(admin, 'PATCH', '/members/friend@example.com', {'fields': {'role': {'stringValue': 'viewer'}}})  # an entry left over from 1.3
    ask(admin, 'PATCH', '/market/tw-0', {'fields': {'market': {'stringValue': 'tw'}}})
    ask(admin, 'PATCH', '/history/history-0', {'fields': {'market': {'stringValue': 'history'}}})
    ask(admin, 'PATCH', '/bars/1101', {'fields': {'gz': {'bytesValue': 'AAAA'}}})
    ask(admin, 'PATCH', '/updater/state', {'fields': {'at': {'stringValue': 'x'}}})
    stranger, friend, unverified = token('stranger@example.com'), token('friend@example.com'), token('friend@example.com', verified=False)
    yes, no = (lambda s: s == 200), (lambda s: s == 403)
    for name, who in (('nobody', None), ('a signed-in stranger', stranger), ('a signed-in address from the old list', friend), ('an unverified address', unverified)):
        got = ask(who, 'GET', '/market'), ask(who, 'GET', '/market/tw-0'), ask(who, 'GET', '/history'), ask(who, 'GET', '/history/history-0'), ask(who, 'GET', '/bars/1101'), ask(who, 'POST', ':batchGet', {'documents': ['projects/%s/databases/(default)/documents/bars/%s' % (PROJECT, c) for c in ('1101', '9999')]})
        check('%s reads the market data without sign-in rules' % name, all(map(yes, got)), got)
        got = ask(who, 'GET', '/bars'), ask(who, 'POST', ':runQuery', {'structuredQuery': {'from': [{'collectionId': 'bars'}]}})
        check('%s reads the single stocks by their code only, not all of them at once' % name, all(map(no, got)), got)
    for name, who in (('nobody', None), ('a signed-in stranger', stranger)):
        got = [ask(who, 'PATCH', '/market/tw-0', {'fields': {'market': {'stringValue': 'us'}}}), ask(who, 'DELETE', '/market/tw-0'), ask(who, 'PATCH', '/history/history-0', {'fields': {'market': {'stringValue': 'us'}}}), ask(who, 'DELETE', '/history/history-0'), ask(who, 'PATCH', '/bars/1101', {'fields': {'gz': {'bytesValue': 'BBBB'}}}), ask(who, 'PATCH', '/bars/2330', {'fields': {'gz': {'bytesValue': 'BBBB'}}}), ask(who, 'DELETE', '/bars/1101'), ask(who, 'GET', '/updater/state'), ask(who, 'GET', '/updater'), ask(who, 'PATCH', '/updater/state', {'fields': {}}), ask(who, 'PATCH', '/other/x', {'fields': {}}), ask(who, 'GET', '/other/x')]
        check(name + ' cannot change data or read the updater', all(map(no, got)), got)
    got = [ask(who, 'GET', '/members/friend@example.com') for who in (None, stranger, friend)] + [ask(who, 'GET', '/members') for who in (None, friend)]
    check('the old list is closed to everyone', all(map(no, got)), got)
    got = [ask(who, 'PATCH', '/members/x@example.com', {'fields': {'role': {'stringValue': 'viewer'}}}) for who in (None, stranger, friend)] + [ask(who, 'DELETE', '/members/friend@example.com') for who in (None, friend)]
    check('nobody can change the old list', all(map(no, got)), got)
    for path in ('/members/friend@example.com', '/market/tw-0', '/history/history-0', '/bars/1101', '/updater/state'):
        ask(admin, 'DELETE', path)

    # what people keep: one document per Google account in each of these, named after its uid
    for part, most in (('watch', 40000), ('extras', 60000)):
        def save(who, uid, fields=None, stamp='at'):
            """Writes the document the way the page does, with the time filled in by the server."""
            write = {'update': {'name': 'projects/%s/databases/(default)/documents/%s/%s' % (PROJECT, part, uid), 'fields': fields or {'list': {'stringValue': '[]'}}}}
            if stamp:
                write['updateTransforms'] = [{'fieldPath': stamp, 'setToServerValue': 'REQUEST_TIME'}]
            return ask(who, 'POST', ':commit', {'writes': [write]})
        own, other, password = 'u-friend@example.com', 'u-stranger@example.com', token('friend@example.com', provider='password')
        mine = '/%s/%s' % (part, own)
        got = [save(friend, own), save(friend, own, {'list': {'stringValue': 'x' * most}}), ask(friend, 'GET', mine)]
        check(part + ': a Google account stores, changes and reads its own', all(map(yes, got)), got)
        got = [ask(who, 'GET', mine) for who in (None, stranger, password)] + [ask(who, 'GET', '/' + part) for who in (None, stranger, friend)]
        check(part + ': nobody else reads it, and nobody can list them', all(map(no, got)), got)
        got = [save(who, own) for who in (None, stranger, password)] + [save(friend, other)] + [ask(who, 'DELETE', mine) for who in (None, stranger, password)]
        check(part + ': nobody else changes or deletes it', all(map(no, got)), got)
        text = {'stringValue': '[]'}
        got = [save(friend, own, {'list': {'stringValue': 'x' * (most + 1)}}), save(friend, own, {'list': {'integerValue': '1'}}), save(friend, own, {'list': text, 'more': text}), save(friend, own, {'other': text}), save(friend, own, {'list': text, 'at': {'timestampValue': '2020-01-01T00:00:00Z'}}, stamp=None), save(friend, own, stamp=None)]
        check(part + ': only a short text and the time of writing are accepted', all(map(no, got)), got)
        got = [ask(friend, 'DELETE', mine)]
        check(part + ': the owner can delete it', all(map(yes, got)) and ask(friend, 'GET', mine) == 404, got)


# ---------- the daily update ----------
def body(seed, size):
    r = random.Random(seed)
    return json.dumps({'rows': [r.getrandbits(8 * size).to_bytes(size, 'big').hex()], 'note': '台股'}, ensure_ascii=False).encode('utf-8')


def bars(**closes):
    """bars.json as the fetching program writes it, one stock a line: bars(c1101=10)."""
    return ('{"rows":[\n' + ',\n'.join('{"symbol":"%s","got":20261225,"d":[20261225],"c":[%s]}' % (k[1:], v) for k, v in closes.items()) + '\n]}').encode('utf-8')


def fetching():
    """fetch() itself, with a program that only writes what it is told to."""
    here, real = pathlib.Path(tempfile.mkdtemp()), (cloud.DATA, cloud.install, publish.subprocess)
    cloud.DATA, cloud.install = here, lambda: None
    (here / 'last-good').mkdir()

    def once(list_sha=None, bars_sha=None, kept=True, name='wide'):
        (here / (name + '.json')).write_bytes(b'{"rows":[]}')
        (here / 'bars.json').write_bytes(bars(c1101=10, c2330=2000))
        (here / 'last-good' / (name + '.json')).unlink(missing_ok=True)
        if kept:
            (here / 'last-good' / (name + '.json')).write_bytes(b'{}')
        wide = {'ok': True, 'asOf': 20261225, 'rows': 2, 'file': str(here / (name + '.json')), 'sha256': list_sha or cloud.sha(b'{"rows":[]}'), 'bars': str(here / 'bars.json'), 'barsSha256': bars_sha or cloud.sha(bars(c1101=10, c2330=2000))}

        def run(*_, **__):
            (here / 'summary.json').write_text(json.dumps({'markets': {name: wide}}), encoding='utf-8')
            return types.SimpleNamespace(returncode=0, stdout='', stderr='')
        publish.subprocess = types.SimpleNamespace(run=run, TimeoutExpired=real[2].TimeoutExpired, SubprocessError=real[2].SubprocessError)
        return publish.fetch([name], [])
    try:
        good, bad, _ = once()
        check('the list of every stock comes with the lines of the single ones', not bad and list(good['wide'][0]['stocks']) == ['1101', '2330'] and json.loads(good['wide'][0]['stocks']['2330'])['c'] == [2000], (good, bad))
        for name in ('wide', 'uswide'):
            got = [once(list_sha='x', name=name)[1], once(bars_sha='x', name=name)[1], once(kept=False, name=name)[1]]
            check('%s is refused when one of its two files is another one, or the last list was lost' % name, all(list(b) == [name] for b in got) and not once(name=name)[1], got)
    finally:
        cloud.DATA, cloud.install, publish.subprocess = real


def update():
    here = pathlib.Path(tempfile.mkdtemp())
    cloud.DATA = here / 'data'
    cloud.STATE = {'classes': here / 'classes.json', 'weights': here / 'index-weights.json', 'splits': cloud.DATA / 'splits.json'}
    os.environ.update(FIREBASE_PROJECT=PROJECT, GOOGLE_TOKEN='owner')
    store, seen = publish.Store(PROJECT, 'owner', HOST), {}
    commit = publish.Store.commit

    def day(answers, age=1, single=bars(c1101=10, c2330=2000), refuse=False, coins=b'', us=b''):
        """One run with made-up answers: {market: file content, or the reason it failed}, and the file of the single stocks."""
        seen.update(wrote=[], gone=[], steps=0)

        def fetch(only, first):
            path, other = cloud.DATA / 'bars.json', cloud.DATA / 'usbars.json'
            seen.update(first=list(first), had={m: (cloud.DATA / (m + '.json')).read_bytes() for m in only if (cloud.DATA / (m + '.json')).exists()}, bars=path.read_bytes() if path.exists() else None, usbars=other.read_bytes() if other.exists() else None)
            good = {m: ({'asOf': 20261225, 'rows': 3, 'warnings': [], 'stocks': publish.lines({'coins': coins, 'uswide': us}.get(m, single))}, answers[m]) for m in only if isinstance(answers[m], bytes)}
            return good, {m: answers[m] for m in only if m not in good}, age

        def noted(self, put, drop=()):
            new, old = ([k[5:] for k in x if k.startswith('bars/')] for x in (put, drop))
            if refuse and new:
                raise SystemExit('Firestore answered 429: no quota')
            seen.update(wrote=seen['wrote'] + new, gone=seen['gone'] + old, steps=seen['steps'] + (1 if new or old else 0))
            commit(self, put, drop)
        publish.fetch, publish.Store.commit = fetch, noted
        for p in here.rglob('*.json'):
            p.unlink()
        cloud.STATE['classes'].write_text('{"fine":{}}', encoding='utf-8')
        out = io.StringIO()
        try:
            with contextlib.redirect_stdout(out):
                publish.main(pause=0)
            return 0, out.getvalue()
        except SystemExit as e:
            return e.code, out.getvalue()

    one = {'tw': body(1, 1300000), 'us': body(2, 1000000), 'crypto': body(3, 90000), 'coins': body(12, 20000), 'ratings': body(4, 20000), 'macro': body(6, 9000), 'history': body(7, 950000), 'wide': body(9, 200000), 'uswide': body(13, 30000)}
    code, _ = day(one)
    docs = publish.stored(store)
    check('the first run stores every market', code == 0 and seen['first'] == list(publish.MARKETS) and all(publish.join(docs, m) == one[m] for m in one), (code, sorted(docs)))
    check('the year of figures is kept apart', sorted(store.read('history')) == ['history-0', 'history-1'] and not any(k.startswith('history') for k in store.read('market')), sorted(store.read('history')))
    check('every stock gets a document of its own', {k: publish.gzip.decompress(d['gz']) for k, d in store.read('bars').items()} == {k: v.encode() for k, v in publish.lines(bars(c1101=10, c2330=2000)).items()} and seen['bars'] is None, sorted(store.read('bars')))
    check('a large market is cut into parts', docs['tw-0']['n'] >= 2 and all(len(d['gz']) <= publish.PART for d in docs.values()), docs['tw-0']['n'])
    code, text = day(one)
    check('the next run gets the last files back', seen['first'] == [] and seen['had'] == one and seen['bars'] == bars(c1101=10, c2330=2000), seen['bars'])
    check('an unchanged market is not written again', code == 0 and text.count('unchanged') == len(publish.MARKETS) and store.read('market')['tw-0']['at'] == docs['tw-0']['at'] and seen['wrote'] == [], (text, seen['wrote']))
    day(one, single=bars(c1101=11, c2330=2000, c6488=500))
    check('only the stocks that changed are written', seen['wrote'] == ['1101', '6488'] and b'[11]' in publish.stored_bars(store)['1101'].encode(), seen['wrote'])
    day(one, single=bars(c1101=11, c6488=500))
    check('one that is gone from the lists is removed', (seen['wrote'], seen['gone']) == ([], ['2330']) and sorted(store.read('bars')) == ['1101', '6488'], (seen['wrote'], seen['gone']))
    day(one, single=bars(c1101=11, c6488=500), coins=bars(**{'ccrypto-ABC': 1, 'ccrypto-幣': 2}))
    check('coins are stored beside the stocks', seen['wrote'] == ['crypto-ABC', 'crypto-幣'] and seen['gone'] == [] and sorted(store.read('bars')) == ['1101', '6488', 'crypto-ABC', 'crypto-幣'], (seen['wrote'], seen['gone']))
    day(one, single=bars(c1101=11, c6488=500), coins=bars(**{'ccrypto-ABC': 1}))
    check('a coin that leaves takes no stock with it, and the stocks are read back without the coins', (seen['wrote'], seen['gone']) == ([], ['crypto-幣']) and seen['bars'] == bars(c1101=11, c6488=500), (seen['wrote'], seen['gone'], seen['bars']))
    america = bars(**{'cus-AAPL': 1, 'cus-BRK-B': 2})
    day(one, single=bars(c1101=11, c6488=500), coins=bars(**{'ccrypto-ABC': 1}), us=america)
    check('so are American companies', (seen['wrote'], seen['gone']) == (['us-AAPL', 'us-BRK-B'], []) and sorted(store.read('bars')) == ['1101', '6488', 'crypto-ABC', 'us-AAPL', 'us-BRK-B'], (seen['wrote'], seen['gone']))
    day(one, single=bars(c1101=11, c6488=500), coins=bars(**{'ccrypto-ABC': 1}), us=bars(**{'cus-AAPL': 1}))
    check('each list gets its own back, and only takes away its own', (seen['bars'], seen['usbars']) == (bars(c1101=11, c6488=500), america) and (seen['wrote'], seen['gone']) == ([], ['us-BRK-B']), (seen['wrote'], seen['gone'], seen['usbars']))
    day(dict(one, uswide='Yahoo answered 429'), single=bars(c1101=12, c6488=500), coins=bars(**{'ccrypto-ABC': 1}))
    check('without their list the American ones stay', (seen['wrote'], seen['gone']) == (['1101'], []) and 'us-AAPL' in store.read('bars'), (seen['wrote'], seen['gone']))
    day(one, single=bars(c1101=11, c6488=500), coins=bars(**{'ccrypto-ABC': 1}))
    day(dict(one, coins='CoinGecko answered 429'), single=bars(c1101=11, c6488=500))
    check('without the list of coins their bars stay', seen['gone'] == [] and 'crypto-ABC' in store.read('bars'), seen['gone'])
    day(one, single=bars(c1101=11, c6488=500))
    store.commit({'bars/1101': {'gz': b'broken'}})
    code, text = day(one, single=bars(c1101=11, c6488=500))
    check('a damaged one is fetched and stored again', code == 0 and 'bars/1101: the stored copy is damaged' in text and seen['bars'] == bars(c6488=500) and seen['wrote'] == ['1101'], (text, seen['bars'], seen['wrote']))
    most, publish.MAX_WRITES = publish.MAX_WRITES, 2
    many = {'c%d' % n: n for n in range(1201, 1206)}
    day(one, single=bars(c1101=11, c6488=500, **many))
    check('many of them go in several steps', seen['wrote'] == [str(n) for n in range(1201, 1206)] and seen['steps'] == 3, (seen['wrote'], seen['steps']))
    publish.MAX_WRITES = most
    code, text = day(dict(one, macro=body(10, 8000), wide=body(11, 100000)), single=bars(c1101=12), refuse=True)
    docs = publish.stored(store)
    check('when they cannot be stored, the other markets are, and the list stays as it was', '429' in str(code) and publish.join(docs, 'macro') == body(10, 8000) and publish.join(docs, 'wide') == one['wide'], (code, text))
    day(one)
    docs = publish.stored(store)
    two = dict(one, tw=body(5, 30000), us='Yahoo answered 429', history=body(8, 5000))
    code, text = day(two)
    docs = publish.stored(store)
    check('a smaller file leaves no old part behind', [k for k in docs if k.startswith(('tw-', 'history-'))] == ['tw-0', 'history-0'] and publish.join(docs, 'tw') == two['tw'] and publish.join(docs, 'history') == two['history'], sorted(docs))
    check('a market that failed keeps its data and the run says so', publish.join(docs, 'us') == one['us'] and 'us' in str(code) and 'us: NOT updated' in text, (code, text))
    code, text = day(dict.fromkeys(publish.MARKETS, 'no network'))
    check('a run without any market changes nothing', publish.stored(store) == docs and code != 0, code)
    store.commit({'market/us-0': dict(docs['us-0'], gz=b'broken')})
    check('a damaged copy is noticed', publish.join(store.read('market'), 'us') is None)
    code, text = day(one)
    check('and replaced by the next good file', code == 0 and 'us: the stored copy is damaged' in text and 'us' in seen['first'] and publish.join(store.read('market'), 'us') == one['us'], (code, text))
    state = publish.json.loads(publish.gzip.decompress(store.read('updater')['state']['gz']))
    check('the classification is kept for the next run', state['classes'] == '{"fine":{}}', state)
    publish.cloud.classes = lambda: cloud.STATE['classes'].write_text('{"fine":{"new":[]}}', encoding='utf-8')
    day(one, age=60)
    state = publish.json.loads(publish.gzip.decompress(store.read('updater')['state']['gz']))
    check('an old classification is rebuilt and stored', state['classes'] == '{"fine":{"new":[]}}', state)


rules()
fetching()
update()
print('%d failed' % failed)
sys.exit(1 if failed else 0)
