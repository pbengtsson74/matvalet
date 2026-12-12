"""Apply the approved Matvalet release migrations to its existing Supabase project."""
import json
import os
from pathlib import Path
import sys
import urllib.error
import urllib.request

PROJECT = 'dazdyggyimbwgibmdjio'
MIGRATIONS = [
    '202612110002_planning.sql', '202612110003_price_book.sql',
    '202612110004_week_navigation.sql', '202612110005_schedule.sql',
    '202612110006_recipe_changes.sql',
]
MARKERS = [
    ["to_regclass('public.planning_pauses') is not null",
     "to_regprocedure('public.mat_paused_days(uuid,date)') is not null",
     "to_regprocedure('public.mat_change_pause(uuid,jsonb)') is not null"],
    ["to_regclass('public.mat_price_book') is not null",
     "to_regprocedure('public.mat_claim_price_refresh(boolean)') is not null",
     "to_regprocedure('public.mat_publish_prices(uuid,jsonb)') is not null"],
    ["coalesce(pg_get_functiondef(to_regprocedure('public.mat_change_pause(uuid,jsonb)')) like '%firstChanged%lockedWeeks%', false)"],
    *[[
        *(f"to_regclass('public.{table}') is not null" for table in (
            'mat_schedule', 'mat_push_devices', 'mat_push_preferences', 'mat_push_sent',
            'mat_ready_events', 'mat_push_test_limit',
        )),
        "to_regprocedure('public.mat_claim_for_week(uuid,boolean,boolean,date,boolean)') is not null",
        "to_regprocedure('public.mat_take_notices(text,uuid,text)') is not null",
    ]],
    [
        "exists(select 1 from information_schema.columns where table_schema='public' and table_name='weeks' and column_name='temporary_exclusions')",
        *(f"exists(select 1 from information_schema.columns where table_schema='public' and table_name='generation_log' and column_name='{col}')" for col in ('replace_day', 'replace_slot', 'requested_exclusions')),
        "to_regprocedure('public.mat_claim_recipes(uuid,boolean,boolean,date,boolean,integer,integer,jsonb)') is not null",
    ],
]
BASE = "to_regclass('public.families') is not null and to_regclass('public.members') is not null and to_regclass('public.weeks') is not null and to_regclass('auth.users') is not null"


class ReleaseError(Exception):
    pass


def query(token, sql):
    request = urllib.request.Request(
        f'https://api.supabase.com/v1/projects/{PROJECT}/database/query',
        data=json.dumps({'query': sql}).encode(),
        headers={'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json'},
    )
    try:
        with urllib.request.urlopen(request, timeout=100) as response:
            payload = response.read()
            return json.loads(payload) if payload else None
    except urllib.error.HTTPError as error:
        raise ReleaseError(f'Supabase Management API avvisade åtgärden (HTTP {error.code}).') from None
    except (OSError, ValueError):
        raise ReleaseError('Supabase Management API kunde inte verifieras.') from None


def migrate():
    token = os.environ.get('SUPABASE_ACCESS_TOKEN', '')
    if not token:
        raise ReleaseError('Befintligt SUPABASE_ACCESS_TOKEN är inte konfigurerat. Ingen SQL kördes.')
    if os.environ.get('MATVALET_SUPABASE_REF') != PROJECT:
        raise ReleaseError('Produktionsprojektet matchar inte verifierad projektreferens. Ingen SQL kördes.')

    markers = [marker for group in MARKERS for marker in group]
    def inventory():
        result = query(token, f"select ({BASE}) as installed, array[{','.join(f'({x})' for x in markers)}] as markers")
        if not isinstance(result, list) or len(result) != 1 or result[0].get('installed') is not True:
            raise ReleaseError('Basmigrationen kunde inte verifieras. Ingen migrations-SQL kördes.')
        return result[0]['markers']

    state = inventory()
    applied = []
    offset = 0
    for group in MARKERS:
        selected = state[offset:offset+len(group)]
        offset += len(group)
        if len(selected) != len(group) or (any(selected) and not all(selected)):
            raise ReleaseError('En migration verkar delvis tillämpad. Kräver manuell schemagranskning.')
        applied.append(all(selected))
    if applied != sorted(applied, reverse=True):
        raise ReleaseError('Migrationerna har tillämpats i oväntad ordning. Kräver manuell schemagranskning.')
    pending = [name for name, installed in zip(MIGRATIONS, applied) if not installed]
    if pending:
        expected = 'array[' + ','.join(str(flag).lower() for flag in state) + ']'
        actual = 'array[' + ','.join(f'({marker})' for marker in markers) + ']'
        statements = [
            'begin;', "set local lock_timeout='8s';", "set local statement_timeout='60s';",
            'select pg_advisory_xact_lock(110018);',
            'lock table public.families in share row exclusive mode;',
            f"do $guard$ begin if ({actual}) is distinct from ({expected}) then raise exception 'Changed migration state'; end if; end $guard$;",
            *(Path('supabase/migrations', name).read_text() for name in pending),
            'commit;',
        ]
        query(token, '\n'.join(statements))
    if not all(inventory()):
        raise ReleaseError('Produktionsschemat passerade inte kontrollen efter migrationsförsöket.')
    print('Produktionsschemat verifierat. Tillämpat i denna körning: ' + (', '.join(pending) or 'inga återstående migrationer'))


if __name__ == '__main__':
    try:
        migrate()
    except ReleaseError as error:
        sys.exit(str(error))
    except Exception:
        sys.exit('Migreringen kunde inte verifieras. Kontrollera projektet innan ett nytt försök.')
