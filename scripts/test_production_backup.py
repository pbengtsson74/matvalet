"""Synthetic backup configuration tests. No production service is contacted."""
import importlib.util
import io
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from urllib.parse import quote

spec = importlib.util.spec_from_file_location('backup', Path(__file__).with_name('production-backup.py'))
backup = importlib.util.module_from_spec(spec)
spec.loader.exec_module(backup)

PROJECT = 'abcdefghijklmnopqrst'
HOST = 'aws-0-eu-north-1.pooler.supabase.com'
PASSWORD = 'Syntetiskt㊣ :/@?#% 😀'
ENCODED = quote(PASSWORD, safe='')
DSN = f'postgresql://postgres.{PROJECT}:{ENCODED}@{HOST}:5432/postgres'


class DiagnosticTests(unittest.TestCase):
    def assert_diagnostic(self, code, dsn=DSN, project=PROJECT):
        with self.assertRaises(backup.BackupError) as caught:
            backup.pooler_options(dsn, project)
        message = str(caught.exception)
        self.assertTrue(message.startswith(code + ':'))
        for value in (PASSWORD, ENCODED, HOST, PROJECT):
            self.assertNotIn(value, message)

    def test_missing_and_invalid_values(self):
        self.assert_diagnostic('DB01', '')
        for project in ('', 'bad', PROJECT.upper()):
            self.assert_diagnostic('DB02', project=project)
        self.assert_diagnostic('DB03', 'https://not-postgres.invalid/')
        self.assert_diagnostic('DB03', DSN + '#fragment')
        self.assert_diagnostic('DB03', DSN.removesuffix('postgres') + 'other')
        self.assert_diagnostic('DB04', DSN.replace(HOST, HOST + '.invalid'))
        for invalid in ('6543', '', 'invalid'):
            self.assert_diagnostic('DB05', DSN.replace(':5432', ':' + invalid))
        self.assert_diagnostic('DB06', DSN.replace('postgres.' + PROJECT, 'postgres'))
        self.assert_diagnostic('DB06', DSN.replace('postgres.' + PROJECT, ''))
        self.assert_diagnostic('DB07', project='bcdefghijklmnopqrstu')
        self.assert_diagnostic('DB08', DSN.replace(ENCODED, ''))
        self.assert_diagnostic('DB08', DSN.replace(':' + ENCODED, ''))

    def test_placeholders_in_clear_and_encoded_form(self):
        for placeholder in ('[YOUR-PASSWORD]', '[your_password]', '%5BYOUR-PASSWORD%5D'):
            self.assert_diagnostic('DB09', DSN.replace(ENCODED, placeholder))

    def test_bad_password_encoding(self):
        for invalid in ('synthetic%G0', '%', '%ff', '%00', '%0a', 'synthetic@bad', 'synthetic[bad]', 'bad/part', 'bad#part', 'bad?part', 'bad part'):
            self.assert_diagnostic('DB10', DSN.replace(ENCODED, invalid))

    def test_valid_uri_preserves_password_and_forces_tls(self):
        options = backup.pooler_options(' ' + DSN + '?sslmode=disable\n', ' ' + PROJECT)
        self.assertEqual(options['PGPASSWORD'], PASSWORD)
        self.assertEqual(options['PGSSLMODE'], 'verify-full')
        self.assertEqual(options['PGSSLROOTCERT'], backup.CA_BUNDLE)
        self.assertEqual(options['PGPORT'], '5432')

    def test_connection_error_does_not_log_external_text(self):
        for message in ('', DSN):
            fake = SimpleNamespace(stdin=io.StringIO(), stdout=io.StringIO(message))
            with self.assertRaisesRegex(backup.BackupError, '^DB11-OTHER:') as caught:
                backup.snapshot_inventory(fake, lambda: DSN.encode())
            self.assertNotIn(DSN, str(caught.exception))
            self.assertNotIn(PASSWORD, str(caught.exception))
            self.assertEqual(fake.stdin.getvalue(), 'SELECT 1;\n')

    def test_classifies_libpq_and_pooler_failures_without_raw_output(self):
        samples = {
            'DB11-DNS': f'could not translate host name "{HOST}" to address: Name or service not known',
            'DB11-NETWORK': f'connection to server at "{HOST}", port 5432 failed: Connection refused',
            'DB11-TIMEOUT': 'connection failed: timeout expired',
            'DB11-TLS-CA': 'root certificate file does not exist',
            'DB11-TLS-HOST': 'verify error:num=62:hostname mismatch',
            'DB11-TLS-CHAIN': 'SSL error: certificate verify failed',
            'DB11-TLS-OTHER': 'server does not support SSL, but SSL was required',
            'DB11-AUTH': 'FATAL: password authentication failed for user "postgres.certificateandtenant"',
            'DB11-POOLER': 'FATAL: Tenant or user not found',
            'DB11-OTHER': 'FATAL: database does not exist',
        }
        for code, diagnostic in samples.items():
            with self.subTest(code=code):
                # Include a synthetic secret-like string to check redaction.
                text = backup.connection_error(f'psql: error: {diagnostic}\n{DSN}'.encode())
                self.assertTrue(text.startswith(code + ':'))
                for sensitive in (DSN, PASSWORD, ENCODED, HOST, diagnostic):
                    self.assertNotIn(sensitive, text)
        self.assertTrue(backup.connection_error(b'FATAL: role "fixture" does not exist').startswith('DB11-POOLER:'))

    def test_passwordless_tls_probes_use_pinned_ca_and_verify_hostname(self):
        pg = backup.pooler_options(DSN, PROJECT)
        output = io.StringIO()
        with patch.object(backup.subprocess, 'run', side_effect=[
            SimpleNamespace(returncode=0, stdout=b'', stderr=b'Verification: OK'),
            SimpleNamespace(returncode=2, stderr=b'fe_sendauth: no password supplied'),
        ]) as run, patch('sys.stdout', output):
            backup.live_tls_check(pg)
        openssl, psql = run.call_args_list
        self.assertIn('-verify_hostname', openssl.args[0])
        self.assertIn('-verify_return_error', openssl.args[0])
        self.assertIn(backup.CA_BUNDLE, openssl.args[0])
        self.assertEqual(psql.kwargs['env']['PGSSLMODE'], 'verify-full')
        self.assertEqual(psql.kwargs['env']['PGSSLROOTCERT'], backup.CA_BUNDLE)
        for probe in (openssl, psql):
            self.assertNotIn('PGPASSWORD', probe.kwargs['env'])
            self.assertEqual(probe.kwargs['input'], b'')
        self.assertNotIn(DSN, output.getvalue())
        self.assertEqual(backup.hash_file(backup.CA_SOURCE), backup.CA_SHA256)


if __name__ == '__main__':
    unittest.main()
