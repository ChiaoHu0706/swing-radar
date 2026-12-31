# Cloud side of the daily update. Standard library only, runs on the cloud machine's own Python.
# Every run starts on an empty machine, so what a run needs from the one before comes from the page's own store:
# the live data files (to fill gaps from) and updater/state (classification, index members, splits).
#   python3 cloud.py prepare tw=<sha256> us=<sha256> crypto=<sha256> ratings=<sha256>   sorts the downloaded files into place, installs PowerShell
#   python3 cloud.py run        fetches all markets, prints one line per market
#   python3 cloud.py wait       waits nine minutes before a second try
#   python3 cloud.py test       runs the two test scripts
#   python3 cloud.py classes    rebuilds the classification (monthly)
#   python3 cloud.py finish     writes state.json and says whether it has to be stored
import glob, hashlib, json, os, pathlib, subprocess, sys, tarfile, time

HERE = pathlib.Path(__file__).resolve().parent
DATA = HERE / 'data'
PWSH = HERE / 'pwsh' / 'pwsh'
PWSH_URL = 'https://github.com/PowerShell/PowerShell/releases/download/v7.6.11/powershell-7.6.11-linux-x64.tar.gz'
PWSH_SHA = '8c0150127a24e1d2058b725d205fde9c64217934f9ff7bb1b5e14ccc68a2d798'
MARKETS = ('tw', 'us', 'crypto', 'ratings')
STATE = {'classes': HERE / 'classes.json', 'weights': HERE / 'index-weights.json', 'splits': DATA / 'splits.json'}


def sha(data):
    return hashlib.sha256(data).hexdigest()


def saved_answers():
    """Files in which the harness kept tool answers that were too long to show, newest first."""
    found = glob.glob(os.path.expanduser('~/.claude/projects/**/tool-results/*'), recursive=True)
    return sorted((f for f in found if os.path.isfile(f)), key=os.path.getmtime, reverse=True)


def prepare(args):
    want = dict(a.split('=', 1) for a in args)
    unknown = [k for k in want if k not in MARKETS]
    if unknown:
        raise SystemExit('unknown market: ' + ' '.join(unknown))
    DATA.mkdir(exist_ok=True)
    state, live = None, {}
    for name in saved_answers():
        raw = pathlib.Path(name).read_bytes()
        start = raw.find(b'{"rows":[')
        if start >= 0:
            # the asset's own text, without the lines the tool puts around it
            close = raw.rfind(b'</untrusted-document')
            end = raw.rfind(b']}', start, close if close > start else len(raw)) + 2
            text = raw[start:end]
            for market in want:
                if market not in live and sha(text) == want[market]:
                    (DATA / (market + '.json')).write_bytes(text)
                    live[market] = want[market]
        elif state is None:
            try:
                doc = json.loads(raw.decode('utf-8'))
                data = doc.get('data')
            except (ValueError, AttributeError):
                continue
            if isinstance(data, dict) and isinstance(data.get('classes'), str):
                state, version = data, doc.get('version')
    if state is None:
        raise SystemExit('updater/state was not found among the saved answers: read it again with as_file true')
    for key, path in STATE.items():
        if state.get(key):
            json.loads(state[key])
            path.write_text(state[key], encoding='utf-8', newline='')
    (HERE / 'state-before.json').write_text(json.dumps({'version': version, 'state': {k: state.get(k) or '' for k in STATE}}), encoding='utf-8')
    (HERE / 'live.json').write_text(json.dumps(want), encoding='utf-8')
    missing = [m for m in MARKETS if m not in live]
    print('last good files: ' + (' '.join(live) or 'none') + (' | NOT found: ' + ' '.join(missing) if missing else ''))
    try:
        install()
    except (OSError, subprocess.SubprocessError, tarfile.TarError) as e:
        print('PowerShell is not installed yet, "run" tries again: ' + str(e)[:300])


def install():
    if not PWSH.exists():
        pack = HERE / 'pwsh.tar.gz'
        subprocess.run(['curl', '-fsSL', '--retry', '3', '-m', '240', '-o', str(pack), PWSH_URL], check=True)
        got = sha(pack.read_bytes())
        if got != PWSH_SHA:
            pack.unlink()
            raise SystemExit('the PowerShell package is not the expected one (sha256 ' + got + '), not installed')
        PWSH.parent.mkdir(exist_ok=True)
        with tarfile.open(pack) as t:
            t.extractall(PWSH.parent, filter='data')
        PWSH.chmod(0o755)
        pack.unlink()
    print('PowerShell ' + subprocess.run([str(PWSH), '-NoProfile', '-Command', '$PSVersionTable.PSVersion.ToString()'], capture_output=True, text=True, check=True).stdout.strip())


def pwsh(script, *args, limit=560):
    env = dict(os.environ, POWERSHELL_TELEMETRY_OPTOUT='1', POWERSHELL_UPDATECHECK='Off')
    return subprocess.run([str(PWSH), '-NoProfile', '-File', str(HERE / script), *args], capture_output=True, text=True, timeout=limit, env=env)


def run():
    path = DATA / 'summary.json'
    path.unlink(missing_ok=True)
    try:
        install()
        r = pwsh('market-update.ps1', '-OutDir', str(DATA), '-Only', ','.join(MARKETS))
        if r.returncode:
            print('exit code', r.returncode, (r.stderr or r.stdout)[-800:])
    except subprocess.TimeoutExpired:
        print('stopped after the time limit; markets finished before that are listed')
    except (OSError, subprocess.SubprocessError, tarfile.TarError) as e:
        print('PowerShell could not be installed or started: ' + str(e)[:300])
    if not path.exists():
        raise SystemExit('no summary.json')
    summary, live = json.loads(path.read_text(encoding='utf-8')), json.loads((HERE / 'live.json').read_text(encoding='utf-8'))
    good = 0
    for m in MARKETS:
        s = summary['markets'].get(m)
        if not s or not s['ok']:
            print(m + ': NOT ok, leave it alone. Reason: ' + (s['reason'] if s else 'not reached'))
            continue
        body = pathlib.Path(s['file']).read_bytes()
        if sha(body) != s['sha256']:
            print(m + ': NOT ok, leave it alone. Reason: the file is not the one that was checked')
            continue
        # without it, lost sessions are not filled and an older day is not noticed
        if m in ('tw', 'us') and not (DATA / 'last-good' / (m + '.json')).exists():
            print(m + ': NOT ok, leave it alone. Reason: the last good file was not found in the step "prepare"')
            continue
        good += 1
        todo = 'unchanged, no upload' if live.get(m) == s['sha256'] else 'UPLOAD %s (sha256 %s)' % (s['file'], s['sha256'][:12])
        print('%s: ok, data to %s, %s rows, %s' % (m, s['asOf'], s['rows'], todo))
        for w in s.get('warnings') or []:
            print('   note: ' + w)
        if len(body) > 3900000:
            print('   note: %d bytes, and the next run can read at most 4194304: the number of bars or names has to come down soon' % len(body))
    print('classesAgeDays: %s' % summary.get('classesAgeDays'))
    print('generatedAt: %s' % summary.get('generatedAt'))
    if not good:
        raise SystemExit('no market passed')


def test():
    for script, args in (('test-engine.ps1', ()), ('test-update.ps1', ('-Data', str(DATA)))):
        r = pwsh(script, *args)
        lines = r.stdout.strip().splitlines()
        print(script + ': ' + (lines[-1] if lines else 'no output'))
        for line in lines:
            if line.startswith('FAIL'):
                print('   ' + line[:400])
        if r.stderr.strip():
            print('   stderr: ' + r.stderr.strip()[-600:])


def classes():
    try:
        r = pwsh('fetch-classes.ps1')
    except subprocess.TimeoutExpired:
        print('failed, the present classification stays: time limit')
        return
    if r.returncode:
        print('failed, the present classification stays: ' + (r.stderr or r.stdout).strip()[-400:])
        return
    lines = r.stdout.splitlines()
    print('rebuilt: ' + ' '.join(x for x in lines if x.startswith('fine '))[:300])
    for x in lines:
        if x.startswith(('coingecko ', 'kept from ')):
            print('   note: ' + x[:300])


def finish():
    now = {}
    for key, path in STATE.items():
        now[key] = path.read_text(encoding='utf-8') if path.exists() else ''
        if now[key]:
            json.loads(now[key])
    stored = json.loads((HERE / 'state-before.json').read_text(encoding='utf-8'))
    before = stored['state']
    for key in STATE:
        now[key] = now[key] or before[key]
    size = len(json.dumps(now, ensure_ascii=False).encode('utf-8'))
    if now == before:
        print('state: unchanged, nothing to store')
    elif size > 240000:
        print('state: %d bytes is too large to store, keep the present one and report it' % size)
    else:
        (HERE / 'state.json').write_text(json.dumps(now, ensure_ascii=False), encoding='utf-8')
        print('state: STORE %s with ifVersion %s (%d bytes), changed: %s' % (HERE / 'state.json', stored['version'], size, ' '.join(k for k in STATE if now[k] != before[k])))


if __name__ == '__main__':
    step = sys.argv[1] if len(sys.argv) > 1 else ''
    if step == 'prepare':
        prepare(sys.argv[2:])
    elif step == 'wait':
        time.sleep(540)
        print('nine minutes are over')
    elif step in ('run', 'test', 'classes', 'finish'):
        {'run': run, 'test': test, 'classes': classes, 'finish': finish}[step]()
    else:
        raise SystemExit('steps: prepare, run, wait, test, classes, finish')
