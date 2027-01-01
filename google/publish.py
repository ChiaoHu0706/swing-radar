# Daily update of the Firebase version: fetches the markets with the same program as the Claude version (daily/)
# and stores them in Cloud Firestore. Standard library only. Runs in GitHub Actions, or by hand in Google Cloud Shell.
#   FIREBASE_PROJECT=<project id> GOOGLE_TOKEN=<access token> python3 google/publish.py
#   python3 google/publish.py --check     only fetches and says how it went, stores nothing and needs no project
#
# market/<name>-<i>   one market, gzip, cut into parts because a document holds at most 1 MiB
# history/history-<i> a year of institutional and margin figures, apart from the others because the page reads all of market/ every time
# bars/<code>         one stock of Taiwan, gzip: daily bars, institutions, margin and fundamentals. The page asks for it when somebody opens that stock
# bars/crypto-<coin>  the daily bars of one coin beside the 40 of crypto
# bars/us-<symbol>    the daily bars of one American company of uswide
# updater/state       classification, index members and splits, for the next run
import base64, datetime, gzip, hashlib, json, os, pathlib, subprocess, sys, tarfile, time, urllib.error, urllib.parse, urllib.request

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / 'daily'))
import cloud

MARKETS = ('tw', 'us', 'crypto', 'coins', 'ratings', 'macro', 'wide', 'uswide', 'history')  # macro（總經、籌碼、行事曆）、history（一年份的籌碼）、wide（全部台股）、uswide（全部美股）與 coins（更多幣種）只有 Firebase 版有
SINGLES = ('coins', 'wide', 'uswide')  # the lists whose stocks have documents of their own in bars/
AGAIN = {'wide': 'bars', 'uswide': 'usbars'}  # the ones the next run needs back, in a file of this name. Binance gives all the bars of a coin every time
PART = 900000
MAX_COMMIT = 9500000  # Firestore takes at most 10 MiB in one request
MAX_WRITES = 400      # and at most 500 documents; the rest is for the ones to delete


class Store:
    def __init__(self, project, token, host=None):
        self.name = 'projects/%s/databases/(default)/documents' % project
        self.base = ('http://%s/v1/' % host) if host else 'https://firestore.googleapis.com/v1/'
        self.token = token

    def call(self, method, path, body=None):
        data = None if body is None else json.dumps(body).encode('utf-8')
        for attempt in range(4):
            req = urllib.request.Request(self.base + path, data=data, method=method, headers={'Authorization': 'Bearer ' + self.token, 'Content-Type': 'application/json'})
            try:
                with urllib.request.urlopen(req, timeout=120) as r:
                    return json.loads(r.read() or b'{}')
            except urllib.error.HTTPError as e:
                text = e.read().decode('utf-8', 'replace')[:400]
                if e.code not in (429, 500, 502, 503, 504) or attempt == 3:
                    raise SystemExit('Firestore answered %d: %s' % (e.code, text))
            except (urllib.error.URLError, TimeoutError) as e:
                if attempt == 3:
                    raise SystemExit('Firestore could not be reached: %s' % e)
            time.sleep(5 * 2 ** attempt)

    def read(self, collection):
        """All documents of a collection as {id: fields}."""
        out, page = {}, ''
        while True:
            r = self.call('GET', '%s/%s?pageSize=100%s' % (self.name, collection, '&pageToken=' + urllib.parse.quote(page) if page else ''))
            for d in r.get('documents', []):
                out[d['name'].rsplit('/', 1)[1]] = {k: plain(v) for k, v in d.get('fields', {}).items()}
            page = r.get('nextPageToken')
            if not page:
                return out

    def commit(self, put, drop=()):
        """Writes and deletes in one step: readers see all of it or nothing."""
        writes = [{'update': {'name': '%s/%s' % (self.name, path), 'fields': {k: typed(v) for k, v in f.items()}}} for path, f in put.items()]
        writes += [{'delete': '%s/%s' % (self.name, path)} for path in drop]
        if writes:
            self.call('POST', self.name + ':commit', {'writes': writes})


def plain(v):
    kind, x = next(iter(v.items()))
    return base64.b64decode(x) if kind == 'bytesValue' else int(x) if kind == 'integerValue' else x


def typed(v):
    if isinstance(v, bytes):
        return {'bytesValue': base64.b64encode(v).decode('ascii')}
    if isinstance(v, datetime.datetime):
        return {'timestampValue': v.strftime('%Y-%m-%dT%H:%M:%SZ')}
    return {'integerValue': str(v)} if isinstance(v, int) else {'stringValue': v}


def place(market):
    """The collection a market is kept in."""
    return 'history' if market == 'history' else 'market'


def stored(store):
    """The documents of every market as {id: fields}."""
    return {**store.read('market'), **store.read('history')}


def cut(market, body, facts):
    """One market as documents. Every part carries the hash of the whole file, so a reader notices a mixture."""
    gz = gzip.compress(body, 9, mtime=0)
    pieces = [gz[i:i + PART] for i in range(0, len(gz), PART)]
    now = datetime.datetime.now(datetime.timezone.utc)
    return {'%s/%s-%d' % (place(market), market, i): dict(facts, market=market, i=i, n=len(pieces), sha=cloud.sha(body), at=now, gz=p) for i, p in enumerate(pieces)}


def join(docs, market):
    """The file of one market from its documents, or None when it is absent or damaged."""
    parts = sorted((d for d in docs.values() if d.get('market') == market), key=lambda d: d['i'])
    if not parts or len(parts) != parts[0]['n']:
        return None
    try:
        body = gzip.decompress(b''.join(p['gz'] for p in parts))
    except (OSError, EOFError):
        return None
    return body if cloud.sha(body) == parts[0]['sha'] else None


def lines(body):
    """bars.json has one stock a line. Returns {code: line}."""
    return {x[11:x.index('"', 11)]: x for x in (y.rstrip(',') for y in body.decode('utf-8').split('\n')) if x.startswith('{"symbol":"')}


def stored_bars(store):
    """What bars/ holds as {code: line}. A damaged document is left out, so the stock is fetched anew."""
    out = {}
    for code, d in store.read('bars').items():
        try:
            out[code] = gzip.decompress(d['gz']).decode('utf-8')
        except (KeyError, OSError, EOFError, ValueError):
            print('bars/%s: the stored copy is damaged' % code)
    return out


def bars_of(market, docs):
    """The part of bars/ that belongs to one of the lists."""
    def owner(code):
        return 'coins' if code.startswith('crypto-') else 'uswide' if code.startswith('us-') else 'wide'
    return {k: v for k, v in docs.items() if owner(k) == market}


def save_bars(store, had, now):
    """Writes the stocks that changed, some hundred in one step. Every document is complete in itself, so a reader never sees a mixture of two days."""
    put, size, n = {}, 0, 0
    for code, line in now.items():
        if had.get(code) == line:
            continue
        gz = gzip.compress(line.encode('utf-8'), 9, mtime=0)
        if len(put) == MAX_WRITES or size + len(gz) * 4 // 3 > MAX_COMMIT:
            store.commit(put)
            put, size = {}, 0
        put['bars/' + code] = {'gz': gz}
        size, n = size + len(gz) * 4 // 3, n + 1
    gone = [c for c in had if c not in now][:500 - MAX_WRITES]
    store.commit(put, ['bars/' + c for c in gone])
    print('bars: %d of %d stocks written, %d removed' % (n, len(now), len(gone)))


def fetch(only, first):
    """Runs the fetching program. Returns the markets that passed as {name: (summary, file content)} and the others as {name: reason}."""
    path = cloud.DATA / 'summary.json'
    path.unlink(missing_ok=True)
    try:
        cloud.install()
        # -File hands an array over as one word, so the markets go through -Command
        script = "& '%s' -OutDir '%s' -Only %s" % (cloud.HERE / 'market-update.ps1', cloud.DATA, ','.join(only))
        env = dict(os.environ, POWERSHELL_TELEMETRY_OPTOUT='1', POWERSHELL_UPDATECHECK='Off')
        env.pop('GOOGLE_TOKEN', None)
        r = subprocess.run([str(cloud.PWSH), '-NoProfile', '-Command', script], capture_output=True, text=True, timeout=900, env=env)
        if r.returncode:
            print('exit code', r.returncode, (r.stderr or r.stdout)[-800:])
    except subprocess.TimeoutExpired:
        print('stopped after the time limit; markets finished before that still count')
    except (OSError, subprocess.SubprocessError, tarfile.TarError) as e:
        print('PowerShell could not be installed or started: ' + str(e)[:300])
    summary = json.loads(path.read_text(encoding='utf-8')) if path.exists() else {'markets': {}}
    good, bad = {}, {}
    for m in only:
        s = summary['markets'].get(m)
        body = pathlib.Path(s['file']).read_bytes() if s and s['ok'] else b''
        if not s or not s['ok']:
            bad[m] = s['reason'] if s else 'not reached'
        elif cloud.sha(body) != s['sha256']:
            bad[m] = 'the file is not the one that was checked'
        # without it, lost sessions are not filled, an older day is not noticed and the record of the candidates (macro) or the year of figures (history) would start over
        elif m in ('tw', 'us', 'macro', 'history', 'wide', 'uswide') and m not in first and not (cloud.DATA / 'last-good' / (m + '.json')).exists():
            bad[m] = 'the last good file could not be read back'
        elif m in SINGLES and cloud.sha(pathlib.Path(s['bars']).read_bytes()) != s['barsSha256']:
            bad[m] = 'the file of the bars is not the one that was checked'
        else:
            good[m] = (dict(s, stocks=lines(pathlib.Path(s['bars']).read_bytes())) if m in SINGLES else s, body)
    return good, bad, summary.get('classesAgeDays') or 0


def read_state():
    return {k: p.read_text(encoding='utf-8') if p.exists() else '' for k, p in cloud.STATE.items()}


def save_state(store, before):
    now = read_state()
    for k, v in now.items():
        if v:
            json.loads(v)
        now[k] = v or before.get(k, '')
    if now != before:
        store.commit({'updater/state': {'gz': gzip.compress(json.dumps(now, ensure_ascii=False).encode('utf-8'), 9, mtime=0), 'at': datetime.datetime.now(datetime.timezone.utc)}})
        print('state: stored, changed: ' + ' '.join(k for k in now if now[k] != before.get(k, '')))
    return now


def main(pause=540):
    store = Store(os.environ['FIREBASE_PROJECT'], os.environ['GOOGLE_TOKEN'], os.environ.get('FIRESTORE_EMULATOR_HOST'))
    docs, cloud_docs = stored(store), store.read('updater')
    cloud.DATA.mkdir(exist_ok=True)
    before = json.loads(gzip.decompress(cloud_docs['state']['gz'])) if 'state' in cloud_docs else {}
    for k, p in cloud.STATE.items():
        if before.get(k):
            json.loads(before[k])
            p.write_text(before[k], encoding='utf-8', newline='')
    present = {d.get('market') for d in docs.values()}
    first = [m for m in MARKETS if not join(docs, m)]
    for m in MARKETS:
        body = join(docs, m)
        if body:
            (cloud.DATA / (m + '.json')).write_bytes(body)
        elif m in present:
            print(m + ': the stored copy is damaged')
    bars = stored_bars(store)
    for m, name in AGAIN.items():
        mine = bars_of(m, bars)
        if mine:
            (cloud.DATA / (name + '.json')).write_text('{"rows":[\n' + ',\n'.join(mine.values()) + '\n]}', encoding='utf-8', newline='')

    good, bad, age = fetch(list(MARKETS), first)
    if bad and pause:
        print('second try in %d s for %s' % (pause, ', '.join('%s (%s)' % x for x in bad.items())), flush=True)
        time.sleep(pause)
        for m in bad:
            # 只有已經移到 last-good 的檔案才能刪；否則那是唯一的好資料
            if (cloud.DATA / 'last-good' / (m + '.json')).exists():
                (cloud.DATA / (m + '.json')).unlink(missing_ok=True)
        # a longer list takes the index and the pool from the market it belongs to
        of = {'wide': 'tw', 'uswide': 'us', 'coins': 'crypto'}
        more, bad, _ = fetch([m for m in MARKETS if m in bad or of.get(m) in bad], first)
        good.update(more)
        bad = {m: x for m, x in bad.items() if m not in good}

    def save(markets):
        put, drop = {}, []
        for m in markets:
            if m not in good:
                print('%s: NOT updated, the page keeps what it has. Reason: %s' % (m, bad[m]))
                continue
            s, body = good[m]
            old = [k for k, d in docs.items() if d.get('market') == m]
            same = join(docs, m) == body
            if not same:
                new = cut(m, body, {'asOf': int(s['asOf']), 'rows': int(s['rows'])})
                put.update(new)
                drop += [p for p in (place(m) + '/' + k for k in old) if p not in new]
            print('%s: ok, data to %s, %s rows, %s, %s s' % (m, s['asOf'], s['rows'], 'unchanged' if same else 'updated', s.get('seconds', '?')))
            for w in s.get('warnings') or []:
                print('   note: ' + w)
        size = sum(len(f['gz']) * 4 // 3 for f in put.values())
        if size > MAX_COMMIT:
            raise SystemExit('%d bytes are too many for one step, nothing was stored' % size)
        store.commit(put, drop)

    # Thousands of stocks do not fit into one step. They go last, and their list after them, so that a failure in between costs the other markets nothing
    save([m for m in MARKETS if m not in SINGLES])
    before = save_state(store, before)
    for m in SINGLES:
        if m in good:
            save_bars(store, bars_of(m, bars), good[m][0]['stocks'])
        save([m])
    if age > 45:
        cloud.classes()
        save_state(store, before)
    if bad:
        raise SystemExit('not updated: ' + ' '.join(bad))


def check():
    cloud.DATA.mkdir(exist_ok=True)
    good, bad, _ = fetch(list(MARKETS), list(MARKETS))
    for m, (s, body) in good.items():
        print('%s: ok, data to %s, %s rows, %d KB, %s s' % (m, s['asOf'], s['rows'], len(body) // 1000, s.get('seconds', '?')))
        for w in s.get('warnings') or []:
            print('   note: ' + w)
    for m, reason in bad.items():
        print('%s: failed. Reason: %s' % (m, reason))
    raise SystemExit(1 if bad else 0)


if __name__ == '__main__':
    check() if '--check' in sys.argv[1:] else main()
