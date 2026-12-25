# Tests for the Firebase version: who may read what (firestore.rules) and how the daily update stores its data (publish.py).
# Needs the Firestore emulator, nothing goes to a real project:
#   firebase emulators:exec --only firestore --project demo-radar "python3 google/test_google.py"
import base64, contextlib, io, json, os, pathlib, random, sys, tempfile, time, urllib.error, urllib.request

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


def add(who, mail, role='viewer', extra=None, stamp=True):
    """The same request as setDoc(doc(db, 'members', mail), {role, added: serverTimestamp()})."""
    fields = {'role': {'stringValue': role}, **(extra or {})}
    write = {'update': {'name': ROOT.split('/v1/')[1] + '/members/' + mail, 'fields': fields}, 'currentDocument': {'exists': False}}
    if stamp:
        write['updateTransforms'] = [{'fieldPath': 'added', 'setToServerValue': 'REQUEST_TIME'}]
    return ask(who, 'POST', ':commit', {'writes': [write]})


def rules():
    admin = 'owner'  # skips the rules in the emulator, as the service account does in the real project
    for mail, role in (('boss@example.com', 'owner'), ('friend@example.com', 'viewer')):
        ask(admin, 'PATCH', '/members/' + mail, {'fields': {'role': {'stringValue': role}}})
    ask(admin, 'PATCH', '/market/tw-0', {'fields': {'market': {'stringValue': 'tw'}}})
    ask(admin, 'PATCH', '/updater/state', {'fields': {'at': {'stringValue': 'x'}}})
    boss, friend, capital = token('boss@example.com'), token('friend@example.com'), token('Friend@Example.com')
    stranger, unverified, password = token('stranger@example.com'), token('friend@example.com', verified=False), token('friend@example.com', provider='password')
    yes, no = (lambda s: s == 200), (lambda s: s == 403)
    for name, who, allowed in (('nobody', None, no), ('a stranger', stranger, no), ('an unverified address', unverified, no), ('a password account', password, no),
                               ('a member', friend, yes), ('a member written in capitals', capital, yes), ('the owner', boss, yes)):
        got = ask(who, 'GET', '/market'), ask(who, 'GET', '/market/tw-0')
        check('%s %s the market data' % (name, 'reads' if allowed is yes else 'does not read'), all(map(allowed, got)), got)
    for name, who in (('nobody', None), ('a stranger', stranger), ('a member', friend), ('the owner', boss)):
        got = [ask(who, 'PATCH', '/market/tw-0', {'fields': {'market': {'stringValue': 'us'}}}), ask(who, 'DELETE', '/market/tw-0'), ask(who, 'GET', '/updater/state'), ask(who, 'GET', '/updater'), ask(who, 'PATCH', '/updater/state', {'fields': {}}), ask(who, 'PATCH', '/other/x', {'fields': {}}), ask(who, 'GET', '/other/x')]
        check(name + ' cannot change data or read the updater', all(map(no, got)), got)
    check('a member sees the own entry', yes(ask(friend, 'GET', '/members/friend@example.com')))
    check('a stranger learns that the own entry is absent', ask(stranger, 'GET', '/members/stranger@example.com') == 404)
    check('a stranger cannot ask about others', no(ask(stranger, 'GET', '/members/friend@example.com')))
    check('a member cannot ask about others or list them', no(ask(friend, 'GET', '/members/boss@example.com')) and no(ask(friend, 'GET', '/members')))
    check('the owner lists the members', yes(ask(boss, 'GET', '/members')))
    check('nobody else adds members', no(add(friend, 'x@example.com')) and no(add(stranger, 'stranger@example.com')) and no(add(None, 'x@example.com')) and no(add(unverified, 'x@example.com')))
    check('the owner adds a member', yes(add(boss, 'new.person+tag@mail.example.com')))
    bad = [add(boss, 'Upper@example.com'), add(boss, 'noaddress'), add(boss, 'a@b@example.com'), add(boss, 'two words@example.com'), add(boss, 'x@example.com', role='owner'), add(boss, 'x@example.com', extra={'more': {'stringValue': '1'}}), add(boss, 'x@example.com', stamp=False)]
    check('the owner cannot add anything else', all(map(no, bad)), bad)
    check('the owner cannot change a role', no(ask(boss, 'PATCH', '/members/friend@example.com', {'fields': {'role': {'stringValue': 'owner'}}})))
    check('the owner cannot be removed', no(ask(boss, 'DELETE', '/members/boss@example.com')))
    check('a member cannot remove anyone', no(ask(friend, 'DELETE', '/members/new.person+tag@mail.example.com')))
    check('the owner removes a member', yes(ask(boss, 'DELETE', '/members/friend@example.com')))
    check('a removed member reads nothing', no(ask(friend, 'GET', '/market')))
    for path in ('/members/boss@example.com', '/members/new.person+tag@mail.example.com', '/market/tw-0', '/updater/state'):
        ask(admin, 'DELETE', path)


# ---------- the daily update ----------
def body(seed, size):
    r = random.Random(seed)
    return json.dumps({'rows': [r.getrandbits(8 * size).to_bytes(size, 'big').hex()], 'note': '台股'}, ensure_ascii=False).encode('utf-8')


def update():
    here = pathlib.Path(tempfile.mkdtemp())
    cloud.DATA = here / 'data'
    cloud.STATE = {'classes': here / 'classes.json', 'weights': here / 'index-weights.json', 'splits': cloud.DATA / 'splits.json'}
    os.environ.update(FIREBASE_PROJECT=PROJECT, GOOGLE_TOKEN='owner')
    store, seen = publish.Store(PROJECT, 'owner', HOST), {}

    def day(answers, age=1):
        """One run with made-up answers: {market: file content, or the reason it failed}."""
        def fetch(only, first):
            seen.update(first=list(first), had={m: (cloud.DATA / (m + '.json')).read_bytes() for m in only if (cloud.DATA / (m + '.json')).exists()})
            good = {m: ({'asOf': 20261225, 'rows': 3, 'warnings': []}, answers[m]) for m in only if isinstance(answers[m], bytes)}
            return good, {m: answers[m] for m in only if m not in good}, age
        publish.fetch = fetch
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

    one = {'tw': body(1, 1300000), 'us': body(2, 1000000), 'crypto': body(3, 90000), 'ratings': body(4, 20000)}
    code, _ = day(one)
    docs = store.read('market')
    check('the first run stores every market', code == 0 and seen['first'] == list(cloud.MARKETS) and all(publish.join(docs, m) == one[m] for m in one), (code, sorted(docs)))
    check('a large market is cut into parts', docs['tw-0']['n'] >= 2 and all(len(d['gz']) <= publish.PART for d in docs.values()), docs['tw-0']['n'])
    code, text = day(one)
    check('the next run gets the last files back', seen['first'] == [] and seen['had'] == one)
    check('an unchanged market is not written again', code == 0 and text.count('unchanged') == 4 and store.read('market')['tw-0']['at'] == docs['tw-0']['at'], text)
    two = dict(one, tw=body(5, 30000), us='Yahoo answered 429')
    code, text = day(two)
    docs = store.read('market')
    check('a smaller file leaves no old part behind', [k for k in docs if k.startswith('tw-')] == ['tw-0'] and publish.join(docs, 'tw') == two['tw'], sorted(docs))
    check('a market that failed keeps its data and the run says so', publish.join(docs, 'us') == one['us'] and 'us' in str(code) and 'us: NOT updated' in text, (code, text))
    code, text = day(dict.fromkeys(cloud.MARKETS, 'no network'))
    check('a run without any market changes nothing', store.read('market') == docs and code != 0, code)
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
update()
print('%d failed' % failed)
sys.exit(1 if failed else 0)
