# DEV-007D · Diagnostik av underhållskontrollen

**Grundorsaken är öppen.** Underlaget visar att Edge Function nådde slutförandets RPC efter validerat ReceptAPI-svar. Stagingbas `76ec36675f59166abace3c0fe3b147627e97fc41`, projekt `xwuuwqkiqlntxjepmawg`. Ingen driftsättning eller verklig API-trafik genomfördes i denna insats.

## Vad testerna skiljer åt

- Edge Function gör cleanup före anropet, tar ett underhållsanspråk, reserverar kvot, läser borttagningslistan och skickar därefter ett separat POST-anrop med JSON `{"removed":[],"complete":true}` för en tom lista. `purge_all` utelämnas och har SQL-standardvärdet false. Det riktade testet verifierar dessa uppgifter med samma Supabase-klient och den riktiga ReceptAPI-adaptern, båda mot syntetiska HTTP-svar.
- Ett direkt SQL-test med rollback verifierar att funktionskroppen och rollens SQL-behörighet fungerar i den testsituationen. De rapporterade REST-proven testade `complete:false` eller utelämnade parametern. De verifierar inte PostgREST-uppslagning och körning med Edge Functions exakta parameteruppsättning och `complete:true`.
- Cleanup håller underhållsradens lås. Samtidiga anrop och en blockerad transaktion kan därför ha betydelse, men de observerade uppgifterna styrker varken låskonflikt, timeout, felaktig behörighet, schema-cache eller ett serialiseringsfel. För nästa slutsats behövs PostgREST-/SQLSTATE-koden och HTTP-status från samma misslyckade slutförande. Exempel på vägledning är PGRST202 för uppslagning, 57014 för avbruten SQL och 55P03 för ett otillgängligt lås. Bekräfta orsaken mot stagingbilden innan någon ändring av SQL eller behörigheter.

## Minimal lokal ändring

Underhållskedjan flyttades oförändrad till en testbar modul. RPC-fel loggas med fas, validerad felkod och numerisk HTTP-status. Rå feltext, detaljer, hints, receptdata, anslutningsuppgifter och nycklar loggas aldrig. Kod utanför tillåtet format ersätts med `UNKNOWN`. Om slutförandet misslyckas gör klienten ingen readinesskontroll och loggar inget lyckat slutförande. `checked_at`, kvot, lås, anropskropp, serverinställningar och aktiveringsspärr ändras inte.

Riktade tester täcker sekvensen från initial cleanup, anspråk, kvot och validerad tom lista till slutförande och readiness. De täcker även ett syntetiskt slutförandefel och att osäkra felfält aldrig loggas. Regression för den verkliga felorsaken kräver först stagingbevis.

Lokalt passerade 3 riktade Vitest-tester, typkontroll, lint och `deno check` för Edge Function.

## Samlad instruktion för produktägaren i Cloud Shell

Gör detta först **efter separat godkännande av driftsättning** från den granskade committen. Kör blocket från checkout av den godkända committen. Det driftsätter bara Edge Function `generate` i staging och läser enbart snävt filtrerade Edge-loggar. Använd Supabase Management API-token i den dolda prompten. Token ska aldrig delas. Ingen Cron-tick eller ReceptAPI-begäran skickas av skriptet. Vänta på nästa ordinarie berättigade försök. Anspråket kan vänta en timme från senaste försök, trots femminuters-Cron. Kör vid behov endast Python-delen igen för nya loggrader.

```bash
supabase functions deploy generate --project-ref xwuuwqkiqlntxjepmawg --use-api && python3 - <<'PY'
from datetime import datetime, timedelta, timezone
from getpass import getpass
import json
import re
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from urllib.error import URLError

project = "xwuuwqkiqlntxjepmawg"
token = getpass("Supabase Management API-token: ")
query = (
    "select cast(timestamp as string) as ts, event_message from function_logs "
    "where regexp_contains(event_message, "
    "r'ReceptAPI: (initial cleanup|maintenance start|maintenance completion|readiness verification|purge) failed "
    "\\(rpc_code=([A-Z0-9]+|UNKNOWN), http_status=[0-9]{1,3}\\)|ReceptAPI: maintenance completed') "
    "order by timestamp desc limit 20"
)
now = datetime.now(timezone.utc)
params = urlencode({
    "sql": query,
    "iso_timestamp_start": (now - timedelta(hours=2)).isoformat(),
    "iso_timestamp_end": now.isoformat(),
})
endpoint = f"https://api.supabase.com/v1/projects/{project}/analytics/endpoints/logs.all?{params}"
try:
    with urlopen(Request(endpoint, headers={"Authorization": f"Bearer {token}"}), timeout=30) as response:
        payload = json.load(response)
except (URLError, ValueError):
    raise SystemExit("Loggläsningen misslyckades. Inga nyttolaster skrevs ut.") from None
finally:
    del token
pattern = re.compile(
    r"ReceptAPI: (?:(?:initial cleanup|maintenance start|maintenance completion|readiness verification|purge)"
    r" failed \(rpc_code=(?:PGRST[0-9]{3}|[0-9][A-Z0-9]{4}|[A-Z][0-9][A-Z0-9]{3}|UNKNOWN), "
    r"http_status=[0-9]{1,3}\)|maintenance completed)"
)
found = False
for row in payload.get("result") or []:
    if match := pattern.search(str(row.get("event_message", ""))):
        timestamp = str(row.get("ts", ""))
        print(timestamp if re.fullmatch(r"[0-9T:.+Z -]{1,40}", timestamp) else "", match.group())
        found = True
if not found:
    print("Inga nya diagnostikrader hittades. Vänta på ordinarie underhållsförsök.")
PY
```

Dela bara de filtrerade raderna. `maintenance completed` visas först efter att den riktiga readiness-RPC:n gav true. Vid fel används felkoden för att rikta nästa diagnostik. Kör aldrig en handgjord `complete:true`-begäran mot staging som ersättning för underhållsflödet, eftersom det kan förflytta kontrollpunkten utan ett validerat leverantörssvar.
