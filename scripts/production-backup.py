"""Create and verify an encrypted logical backup without logging database output."""
from collections import Counter
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from urllib.parse import unquote, urlsplit

POSTGRES = 'postgres:18-bookworm@sha256:e742a2668255221388004f3a42b6150a2103f5054ab3a4a93ae9e4f01e551c35'
CA_BUNDLE = '/run/matvalet-supabase-ca.crt'
CA_SOURCE = Path(__file__).resolve().with_name('certs') / 'supabase-prod-ca-2021.crt'
CA_SHA256 = '700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7'
REQUIRED = {
    '"auth"."users"', '"auth"."identities"', '"auth"."sessions"',
    '"public"."families"', '"public"."members"', '"public"."weeks"', '"public"."votes"',
    '"public"."ballots"', '"public"."proposals"', '"public"."recipes"',
    '"public"."ingredients"', '"public"."meals"', '"public"."shopping"',
}
COPY_HEADER = re.compile(rb'^COPY ("(?:[^"]|"")+"\."(?:[^"]|"")+") \(.*\) FROM stdin;\n$')
DDL_HEADER = re.compile(rb'^CREATE (?:UNLOGGED )?TABLE ("(?:[^"]|"")+"\."(?:[^"]|"")+") \(')



class BackupError(Exception):
    pass


def pooler_options(dsn, project):
    dsn, project = dsn.strip(), project.strip()
    if not dsn:
        raise BackupError('DB01: Anslutningssträngen saknas. Kontrollera MATVALET_BACKUP_DSN under Actions Secrets.')
    if not project or not re.fullmatch(r'[a-z0-9]{20}', project):
        raise BackupError('DB02: Projektvariabeln saknas eller är ogiltig. Ange 20 små bokstäver eller siffror i MATVALET_BACKUP_PROJECT_REF under Actions Variables.')

    # Inspect the authority without printing it. urlsplit rejects an unescaped
    # placeholder with square brackets before it can classify the password.
    scheme, separator, remainder = dsn.partition('://')
    if not separator or scheme.lower() not in ('postgres', 'postgresql'):
        raise BackupError('DB03: Fel URI-format. Kopiera Session Pooler som en PostgreSQL-URI.')
    authority = re.split(r'[/#?]', remainder, maxsplit=1)[0]
    userinfo, at, _ = authority.rpartition('@')
    _, colon, raw_password = userinfo.partition(':')
    decoded_probe = unquote(raw_password).strip().lower() if at and colon else ''
    if decoded_probe in ('[your-password]', '[your_password]', '<your-password>', '<your_password>'):
        raise BackupError('DB09: Lösenordsplatshållaren finns kvar. Ersätt den med det URI-kodade databaslösenordet.')
    unescaped_delimiter = not at and re.match(
        r'^postgres\.[a-z0-9]{20}:[^@]*[/?#][^@]*@', remainder,
    )
    unsafe_password = at and colon and (
        authority.count('@') > 1 or any(c in raw_password for c in '[]')
        or any(ord(c) < 33 or ord(c) == 127 for c in raw_password)
    )
    if unescaped_delimiter or unsafe_password:
        raise BackupError('DB10: Ogiltig lösenordskodning. Bygg URI:n med det okodade lösenordet i den lokala hjälpsidan.')
    if any(ord(c) < 33 or ord(c) == 127 for c in dsn):
        raise BackupError('DB03: Fel URI-format. Ta bort radbrytningar och använd URI-kodning för blanksteg i lösenordet.')
    try:
        uri = urlsplit(dsn)
    except ValueError:
        raise BackupError('DB03: Fel URI-format. Kopiera hela Session Pooler-URI:n utan citattecken.') from None

    hostname = uri.hostname or ''
    if not re.fullmatch(r'[a-z0-9-]+\.pooler\.supabase\.com', hostname):
        raise BackupError('DB04: Fel serveradress. Använd Supabases värdnamn för Session Pooler.')
    try:
        port = uri.port
    except ValueError:
        port = None
    if port != 5432:
        raise BackupError('DB05: Fel eller saknad port. Session Pooler ska använda port 5432.')
    if uri.path != '/postgres' or uri.fragment:
        raise BackupError('DB03: Fel URI-format. Databassökvägen ska vara /postgres och URI:n får inte ha ett fragment.')
    try:
        username = unquote(uri.username or '', errors='strict')
    except UnicodeError:
        username = ''
    if not re.fullmatch(r'postgres\.[a-z0-9]{20}', username):
        raise BackupError('DB06: Fel eller saknat användarnamn. Använd postgres. följt av projektets 20 tecken långa referens.')
    if username != 'postgres.' + project:
        raise BackupError('DB07: Projektref i användarnamnet matchar inte MATVALET_BACKUP_PROJECT_REF.')
    if not uri.password:
        raise BackupError('DB08: Lösenordet saknas i anslutningssträngen.')
    if not re.fullmatch(r"(?:[A-Za-z0-9._~!$&'()*+,;=:\-]|%[0-9A-Fa-f]{2})+", uri.password):
        raise BackupError('DB10: Ogiltig lösenordskodning. Bygg URI:n med det okodade lösenordet i den lokala hjälpsidan.')
    try:
        password = unquote(uri.password, errors='strict')
        if any(ord(char) < 32 or ord(char) == 127 for char in password):
            raise ValueError()
    except (UnicodeError, ValueError):
        raise BackupError('DB10: Ogiltig lösenordskodning. Bygg URI:n med det okodade lösenordet i den lokala hjälpsidan.') from None
    return {
        'PGHOST': hostname,
        'PGPORT': '5432',
        'PGDATABASE': 'postgres',
        'PGUSER': 'postgres.' + project,
        'PGPASSWORD': password,
        'PGSSLMODE': 'verify-full',
        'PGSSLROOTCERT': CA_BUNDLE,
        'PGGSSENCMODE': 'disable',
        'PGCONNECT_TIMEOUT': '15',
        'PGOPTIONS': '-c statement_timeout=480000 -c idle_in_transaction_session_timeout=540000',
    }


def pg_tool(*args, pg=None, network=True):
    env = {'PATH': os.environ['PATH'], 'LC_ALL': 'C'}
    options = []
    for key, value in (pg or {}).items():
        env[key] = value
        options.extend(['--env', key])
    return [
        'docker', 'run', '--rm', '--pull=never', '-i', '--network', 'host' if network else 'none',
        '--cap-drop=ALL', '--security-opt=no-new-privileges', '--read-only', '--env', 'LC_ALL=C',
        '--mount', f'type=bind,source={CA_SOURCE},target={CA_BUNDLE},readonly',
        *options, POSTGRES, *args,
    ], env


def run_silent(argv, *, env=None, stdin=None, stdout=subprocess.DEVNULL, input_data=None):
    return subprocess.run(argv, env=env, stdin=stdin, stdout=stdout, stderr=subprocess.DEVNULL,
                          input=input_data, check=True, timeout=600)


CONNECTION_FAILURES = (
    ('DB11-DNS: DNS-uppslagningen av Session Pooler misslyckades.', (
        'could not translate host name', 'temporary failure in name resolution',
        'name or service not known', 'no address associated with hostname',
    )),
    ('DB11-TLS-CA: Klienten kunde inte läsa CA-paketet.', (
        'root certificate file', 'error loading file', 'no certificate or crl found', 'cannot load ca certificate',
    )),
    ('DB11-TLS-HOST: Servercertifikatet matchar inte Session Poolers värdnamn.', (
        'hostname mismatch', 'does not match host name', 'does not match hostname',
    )),
    ('DB11-TLS-CHAIN: Serverns certifikatkedja kunde inte verifieras.', (
        'certificate verify failed', 'certificate verification failed', 'server certificate',
        'certificate has expired', 'certificate is not yet valid', 'self-signed certificate',
        'unable to get local issuer certificate', 'unable to verify the first certificate', 'unable to get issuer certificate',
    )),
    ('DB11-TLS-OTHER: TLS-handtryckningen misslyckades av en annan orsak.', (
        'certificate required', 'ssl error', 'tls error', 'tls handshake', 'ssl handshake',
        'ssl is required', 'does not support ssl', 'ssl negotiation',
        'no encryption', 'ssl connection has been closed', 'ssl syscall error', 'unexpected eof while reading',
    )),
    ('DB11-POOLER: Session Pooler känner inte igen användaren eller projektet.', (
        'tenant or user not found', 'tenant not found', 'unknown tenant', 'invalid tenant',
        'invalid pooler user', 'invalid username', 'unknown project', 'project not found',
        'user not found', 'role does not exist',
    )),
    ('DB11-AUTH: PostgreSQL avvisade autentiseringen. Kontrollera databaslösenordet.', (
        'password authentication failed', 'authentication failed', 'no password supplied',
        'password is required', 'invalid password', 'authentication errors',
        'authentication method', 'no pg_hba.conf entry', 'sasl authentication',
    )),
    ('DB11-TIMEOUT: Anslutningen till Session Pooler nådde tidsgränsen.', (
        'timeout expired', 'timed out', 'connection timeout', 'connect timeout', 'query_wait_timeout', 'login timeout',
    )),
    ('DB11-NETWORK: Nätverksanslutningen till Session Pooler misslyckades.', (
        'connection refused', 'network is unreachable', 'no route to host',
        'host is unreachable', 'connection reset', 'broken pipe', 'could not send data',
        'could not receive data', 'server closed the connection unexpectedly',
    )),
)
CONNECTION_OTHER = 'DB11-OTHER: PostgreSQL-anslutningen misslyckades av en annan orsak.'


def connection_error(diagnostic):
    # Messages can contain connection details. Never interpolate diagnostics in a log.
    text = diagnostic.decode('utf-8', errors='replace').lower()
    text = re.sub(r'(could not translate host name|connection to server at) "[^"\n]*"', r'\1', text)
    if re.search(r'role "[^"\n]*" does not exist', text):
        return 'DB11-POOLER: Session Pooler känner inte igen användaren eller projektet.'
    for message, markers in CONNECTION_FAILURES:
        if any(marker in text for marker in markers):
            return message
    return CONNECTION_OTHER


def verify_container(pg, tls_only=False):
    if not CA_SOURCE.is_file() or hash_file(CA_SOURCE) != CA_SHA256:
        raise BackupError('DB11-TLS-CA: Supabases CA-certifikat saknas eller har en oväntad kontrollsumma.')

    password_check = 'test -z "$PGPASSWORD"' if tls_only else 'test -n "$PGPASSWORD"'
    args, env = pg_tool(
        'sh', '-ec',
        'test -n "$PGHOST" && test -n "$PGPORT" && test -n "$PGDATABASE" && '
        'test -n "$PGUSER" && test "$PGSSLMODE" = verify-full && '
        f'test "$PGSSLROOTCERT" = {CA_BUNDLE} && test "$PGGSSENCMODE" = disable && '
        f'test -n "$PGCONNECT_TIMEOUT" && test -n "$PGOPTIONS" && {password_check}',
        pg=pg, network=False,
    )
    try:
        run_silent(args, env=env)
    except (OSError, subprocess.SubprocessError):
        raise BackupError('DB11-OTHER: PostgreSQL-klienten kunde inte starta med förväntade anslutningsvariabler i Docker.') from None

    args, env = pg_tool(
        'openssl', 'x509', '-in', CA_BUNDLE, '-noout',
        network=False,
    )
    try:
        run_silent(args, env=env)
    except (OSError, subprocess.SubprocessError):
        raise BackupError('DB11-TLS-CA: PostgreSQL-klienten kunde inte läsa det monterade Supabase-certifikatet i Docker.') from None


def live_tls_check(pg):
    """Probe the real pooler without sending a database password or query."""
    host = pg['PGHOST']
    args, env = pg_tool(
        'openssl', 's_client', '-starttls', 'postgres', '-brief',
        '-connect', host + ':' + pg['PGPORT'],
        '-servername', host, '-verify_hostname', host,
        '-verify_return_error', '-CAfile', CA_BUNDLE,
    )
    try:
        result = subprocess.run(args, env=env, input=b'', stdout=subprocess.PIPE,
                                stderr=subprocess.PIPE, timeout=30)
    except subprocess.TimeoutExpired:
        raise BackupError('DB11-TIMEOUT: Det lösenordsfria TLS-provet nådde tidsgränsen.') from None
    if result.returncode or b'Verification: OK' not in result.stderr + result.stdout:
        raise BackupError(connection_error(result.stderr + result.stdout))
    print('OpenSSL: Certifikatkedja och värdnamn verifierade mot Session Pooler.', flush=True)
    passwordless = {key: value for key, value in pg.items() if key != 'PGPASSWORD'}
    passwordless.update(PGPASSFILE='/dev/null', PGGSSENCMODE='disable')
    args, env = pg_tool('psql', '-X', '-qAt', '-w', pg=passwordless)
    try:
        result = subprocess.run(args, env=env, input=b'', stdout=subprocess.DEVNULL,
                                stderr=subprocess.PIPE, timeout=30)
    except subprocess.TimeoutExpired:
        raise BackupError('DB11-TIMEOUT: PostgreSQL-klientens lösenordsfria prov nådde tidsgränsen.') from None
    if result.returncode and b'no password supplied' not in result.stderr.lower():
        raise BackupError(connection_error(result.stderr))
    print('libpq: verify-full och samma CA-paket verifierade. Inget lösenord eller SQL skickades.', flush=True)


def snapshot_inventory(session, read_diagnostic):
    try:
        session.stdin.write('SELECT 1;\n')
        session.stdin.flush()
        connected = session.stdout.readline().strip() == '1'
    except (OSError, UnicodeError):
        connected = False
    if not connected:
        raise BackupError(connection_error(read_diagnostic()))
    sql = r'''
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL quote_all_identifiers=on;
SET LOCAL search_path=pg_catalog;
SELECT pg_export_snapshot();
SELECT current_setting('server_version_num');
SELECT format(
  'SELECT json_build_array(%L,count(*)) FROM ONLY %I.%I',
  format('%I.%I',n.nspname,c.relname),n.nspname,c.relname)
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname IN ('auth','public') AND c.relkind='r'
ORDER BY n.nspname,c.relname
\gexec
SELECT 'inventory-end';
'''
    session.stdin.write(sql)
    session.stdin.flush()
    snapshot = session.stdout.readline().strip()
    version = session.stdout.readline().strip()
    if not re.fullmatch(r'[0-9A-Fa-f-]{8,64}', snapshot) or not version.isdecimal():
        raise BackupError('Anslutningen lyckades men en konsekvent databasögonblicksbild kunde inte verifieras.')
    if int(version) // 10000 > 18:
        raise BackupError('Databasen kräver en nyare pg_dump-klient.')
    inventory = {}
    for line in session.stdout:
        if line.strip() == 'inventory-end':
            if not REQUIRED <= inventory.keys():
                raise BackupError('Obligatoriska auth- eller apptabeller saknas i källdatabasen.')
            return snapshot, inventory
        table, count = json.loads(line)
        inventory[table] = count
    raise BackupError('Databasens tabellinventering blev ofullständig.')


def dump_database(dump, pg):
    args, env = pg_tool('psql', '-X', '-qAt', '-w', '-v', 'ON_ERROR_STOP=1', pg=pg)
    # Keep diagnostics in an anonymous RAM file so stderr cannot block the client or reach the runner log.
    with tempfile.TemporaryFile(dir='/dev/shm') as diagnostic:
        with subprocess.Popen(args, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                              stderr=diagnostic, text=True) as session:
            try:
                snapshot, inventory = snapshot_inventory(session, lambda: os.pread(diagnostic.fileno(), 65536, 0))
                args, env = pg_tool(
                    'pg_dump', '-w', '--format=custom', '--quote-all-identifiers',
                    '--schema=auth', '--schema=public', '--snapshot=' + snapshot, pg=pg,
                )
                with dump.open('xb') as archive:
                    run_silent(args, env=env, stdout=archive)
                return inventory
            finally:
                try:
                    session.stdin.close()
                except OSError:
                    pass
                try:
                    session.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    session.kill()


def verify_dump(archive, inventory):
    counts = Counter()
    schema_tables = set()
    table = None
    args, env = pg_tool('pg_restore', '--exit-on-error', '--file=-', network=False)
    with archive.open('rb') as dump, subprocess.Popen(
        args, env=env, stdin=dump, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
    ) as reader:
        try:
            for line in reader.stdout:
                if table is not None:
                    if line == b'\\.\n':
                        table = None
                    else:
                        counts[table] += 1
                    continue
                schema = DDL_HEADER.match(line)
                if schema:
                    schema_tables.add(schema[1].decode())
                header = COPY_HEADER.fullmatch(line)
                if header:
                    table = header[1].decode()
                    if table in counts:
                        raise BackupError('Flera datasektioner hittades för en tabell.')
                    counts[table] = 0
            if reader.wait(timeout=10) or table is not None or dict(counts) != inventory or not inventory.keys() <= schema_tables:
                raise BackupError('Arkivets läsbarhet, tabellista eller radantal kunde inte verifieras.')
        finally:
            if reader.poll() is None:
                reader.kill()


def hash_file(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def gpg(home, key, *args):
    run_silent([
        'gpg', '--no-options', '--homedir', str(home), '--batch', '--no-tty', '--quiet',
        '--no-symkey-cache', '--pinentry-mode', 'loopback', '--passphrase-fd', '0', *map(str, args),
    ], input_data=key + b'\n')


def backup(output, pg, key):
    # Plaintext never enters the workspace, a runner artifact, or persistent disk.
    with tempfile.TemporaryDirectory(prefix='matvalet-', dir='/dev/shm') as temporary:
        root = Path(temporary)
        home = root / 'gpg'
        home.mkdir(mode=0o700)
        dump, restored = root / 'original.dump', root / 'verified.dump'
        encrypted = root / 'production.dump.gpg'
        print('Skapar en konsekvent logisk backup.', flush=True)
        inventory = dump_database(dump, pg)
        print('Kontrollerar fullständig dekryptering och samtliga radantal.', flush=True)
        gpg(home, key, '--symmetric', '--cipher-algo', 'AES256', '--compress-algo', 'none',
            '--s2k-mode', '3', '--s2k-digest-algo', 'SHA256', '--s2k-count', '65011712',
            '--output', encrypted, dump)
        gpg(home, key, '--decrypt', '--output', restored, encrypted)
        if hash_file(dump) != hash_file(restored):
            raise BackupError('Dekrypterad backup matchar inte originalet.')
        verify_dump(restored, inventory)
        output.parent.mkdir(mode=0o700)
        with encrypted.open('rb') as source, output.open('xb') as target:
            while chunk := source.read(1024 * 1024):
                target.write(chunk)
        return hash_file(output)


def main():
    os.umask(0o077)
    if sys.argv[1:] == ['--prepare']:
        run_silent(['docker', 'pull', POSTGRES])
        return
    tls_only = sys.argv[1:] == ['--tls-check']
    if sys.argv[1:] and not tls_only:
        raise BackupError('Ogiltigt kommando.')
    dsn = os.environ.pop('MATVALET_BACKUP_DSN', '')
    key = os.environ.pop('MATVALET_BACKUP_KEY', '')
    project = os.environ.pop('MATVALET_BACKUP_PROJECT_REF', '')
    if not tls_only and not re.fullmatch(r'[A-Za-z0-9_-]{43}', key):
        raise BackupError('Använd en separat nyckel genererad från 32 slumpbyte.')
    pg = pooler_options(dsn, project)
    if tls_only:
        pg.pop('PGPASSWORD')
    verify_container(pg, tls_only=tls_only)
    if tls_only:
        live_tls_check(pg)
        return
    output = Path(os.environ['RUNNER_TEMP']) / 'matvalet-encrypted' / 'production.dump.gpg'
    digest = backup(output, pg, key.encode('ascii'))
    with Path(os.environ['GITHUB_STEP_SUMMARY']).open('a', encoding='utf-8') as summary:
        summary.write('## Verifierad backup för fd0ee14\n\n'
                      'Dekryptering, full arkivläsning och jämförelse av tabeller och radantal godkända.\n\n'
                      f'SHA-256 (krypterad fil) `{digest}`\n')
    print('Krypterad backup verifierad. Klar att ladda upp.')


if __name__ == '__main__':
    try:
        main()
    except BackupError as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
    except Exception:
        # Never render an exception that may include DSN, SQL, output or runner state.
        print('Backupen avbröts. Kontrollera anslutning, rättigheter och runnerkapacitet. Ingen backup är godkänd.', file=sys.stderr)
        sys.exit(1)
