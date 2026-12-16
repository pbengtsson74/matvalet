# DEV-007A–C · Förberedelse, staging och återställning

Kandidat `c6000eba035fb88c7cd37f825f410ba8f3809fd8`. [Draft PR #7](https://github.com/pbengtsson74/matvalet/pull/7). Stagingprojekt `xwuuwqkiqlntxjepmawg`. [Nuvarande staging](https://pbengtsson74.github.io/matvalet/staging/).

| Del | Status |
| --- | --- |
| A | Befintlig backuplösning inventerad. En krypterad syntetisk kopia av Auth och appdata provåterställd i nätverksisolerad PostgreSQL 18. Färsk backup från Supabase staging och provåterställning av den kopian blockerade av saknad staginganslutning. |
| B | Uppgraderingen 001–013 → 014–018 körd lokalt på den återställda databasen. Inga migrationer, Edge Functions eller frontend installerade i Supabase/Pages staging i denna etapp. Fullständig status i det riktiga projektet återstår. |
| C | Syntetiskt rensningsprov och historikjämförelse i isolerade databaser. Rensning av verklig stagingkopia återstår. Ingen historik raderad i staging. |

## Stagingåtkomst och migrationsstatus

Produktägaren har redan kontrollerat att 013 finns, att 014–018 förefaller saknas och att Cron är installerad men inaktiv. Bevara den statusen tills den färska kopian är provåterställd. Projektet har ingen tillgänglig databasinloggning i arbetsmiljön. GitHub-integrationen svarade 403 vid försök att lista backuprepots Actions-secrets. Äldre lyckade backupjobb är inget bevis för aktuell åtkomst eller aktuella data. Ingen backup-workflow startades.

Produktägaren behöver göra stagingprojektets Session Pooler på port 5432, projektets betrodda CA och stagingdatabasens inloggning tillgängliga genom en privat hemlighetskanal till den godkända exekveringsmiljön. Anslut med `sslmode=verify-full` och kontrollera projektref i pooleranvändaren innan kontakt. För separat Edge Function-driftsättning behövs en kortlivad stagingbegränsad Supabase-token eller motsvarande dashboardåtkomst. Inga hemligheter ska lämnas i chatten eller GitHub. Använd aldrig produktionsanslutningen för detta uppdrag.

Jämför stabila schemaobjekt med alla migrationsfiler 001–018. Om SQL Editor användes för tidigare migrationer kan Supabases migrationsjournal sakna poster även när SQL-filerna har tillämpats. Läs journalen om den finns och jämför funktionssignaturer, definitioner, RLS och triggers mot den isolerade installationen. Följande sentineller kompletterar journalen. Avbryt om markörerna är inkonsekventa, eller om resultatet visar en delinstallation som inte kan förklaras.

| Migration | Kontroll i katalogen |
| --- | --- |
| 013 | `mat_invitation_registration(text)`, `mat_complete_invitation_registration()` och dess trigger på `auth.users` |
| 014 | Definitionerna för `mat_system_manage_household(text,jsonb,uuid)` och `mat_schedule_targets()`. Aktiv hushållsgräns fyra och ingen automatisk generering. |
| 015 | `mat_receptapi_quota`, `mat_receptapi_cache`, `mat_receptapi_cleanup(text[],boolean,boolean)` och arkivtriggern |
| 016 | `mat_manual_week_allowed(date,timestamptz)`, `mat_plan_days(jsonb)` och de ändrade planerings- och publiceringsfunktionerna |
| 017 | `meals.custom_name`, `mat_household_updates`, RLS och tabellens medlemskap i `supabase_realtime` |
| 018 | `mat_dinner_history_rows`, `mat_actual_dinners(uuid,date)`, `mat_dinner_history()` och aktuell veckoplaneringsdefinition |

## Backup och provåterställning

Återanvänd principerna och exportinventeringen från privata backuprepots `production-backup.py` och den nätverksisolerade återställningen i `ops/staging-restore` (`267ea2c`). Produktionsworkflowet har tidigare sparat krypterade artefakter i GitHub med ett dygns retention. Det är olämpligt här eftersom DEV-007 förbjuder backupfiler i GitHub även om de är krypterade.

1. Använd en versionskompatibel PostgreSQL-klient och en konsekvent logisk dump av `auth` och `public` från samma snapshot. Inventera beroenden, rollnamn, extensioner och data från samma snapshot. Exportera separat nödvändiga tjänsteinställningar i en godkänd privat kanal. Databasdumpen ersätter varken Edge Functions, Auth-konfiguration, Vault, tjänstehemligheter eller Cron-konfiguration.
2. Kryptera före varaktig lagring och håll nyckeln skild från arkivet. Spara krypterad kopia i privat lagring utanför GitHub. Använd ett dygns retention för tillfälliga kopior av provet. Behåll rollbackkopian fram till att staging har godkänts, med ett uttryckligt raderingsdatum och åtkomstbegränsad förvaring. Skriv inte okrypterade kopior till varaktig lagring. Avlägsna lokala arbetskopior efter verifiering.
3. Provåterställ till separat PostgreSQL utan nätverk eller portpublicering. Återskapa nödvändiga extensioner och roller, stoppa om `pg_restore` rapporterar fel och jämför tabeller, radantal och relationer i Auth och appdata. En SQL-provkopia verifierar data och schema. Bekräfta faktisk inloggning och Realtime separat i avsedd stagingmiljö efter uppgradering.
4. Tillåt inga klienter, Cron-jobb eller externa anrop under återställning. När en backup kan innehålla ReceptAPI-data, håll integrationen av och kör `public.mat_receptapi_cleanup(array[]::text[],false,true)` i den isolerade kopian innan åtkomst öppnas. Verifiera aktiva receptposter, ingredienser, arkiv, cache och automatiska inköpsrader. Bekräfta att manuella inköpsrader och faktiska middagar kvarstår. Kontrollera även exporter, offlinekopior och tidigare arkiv om de finns.
5. Före DEV-007D krävs en verifierad policy för krypterade kopior och andra exporter. Gallra eller uteslut extern data inom leverantörens tidsgränser enligt [DEV-002](DEV-002.md). Håll 90+10 per UTC-dygn, 21 dagars standardretention och cache av som standard. Sätt inte aktiveringsspärren till true i A–C.

### Resultat från den lokala provåterställningen

PostgreSQL 18 kördes utan nätverk och publicerade portar. En syntetisk 001–013-databas exporterades som `pg_dump -Fc`, krypterades med GPG AES-256 och återställdes i en separat instans. Dekrypterade bytes, 28 tabeller i `auth` och `public` samt radantal och kontrollsumma för två Auth-användare, två identiteter och två medlemskap stämde. Två fastställda middagar fanns kvar. Kontrollsumman för Auth och medlemskap stämde även efter 014–018. Testkopian använde en förenklad Auth-struktur. Faktisk Supabase Auth återstår att verifiera.

Båda `EXCEPT ALL`-jämförelserna gav noll avvikelser. Efter rensning av en avgränsad syntetisk avslutad vecka återgavs samma historik för båda hushållen. Provet rullades tillbaka. En andra syntetisk dump med en extern receptkopia återställdes i ännu en isolerad instans. Full rensning tog bort aktivt externt innehåll, ingredienser, cache och den automatiska inköpsraden. Manuellt tillagd vara, två faktiska middagar och två kompakta historikrader fanns kvar. Arkivets reducering till sammanfattningar verifierades dessutom av de riktade PGlite-testerna. Ingen verklig Auth-tjänst, backup eller hushållsdata användes.

## Uppgraderingsordning

Efter godkänd riktig backup och provåterställning, identifiera senaste fullständiga migration och tillämpa endast återstående filer i ordning. Vid förväntat utgångsläge innebär det 014 `dev001`, 015 `receptapi`, 016 `week_planning`, 017 `custom_dinner`, 018 `dinner_history`. Verifiera varje migrations transaktion och motsvarande objekt före nästa. Skifta till rätt kod för `generate`, `invitation` och `push` i staging efter kompatibilitetskontroll. Använd stagingprojektets publika klientnyckel och exakt projektadress i stagingbygget. Publicera endast `staging/` på nuvarande statiska Pages-gren. Den äldre stagingworkflowen låser en äldre preview och ska inte användas som den står. Hashverifiera produktion och preview före och efter stagingpubliceringen.

Verifiera RLS med två separata testhushåll och riktiga Auth-sessioner, inklusive hushållsisolering och återkallad medlem. Prova separata samtidiga databasanslutningar, Realtime-publikation, planering, röstning, eget middagsval och handlingslista. Prova Cron och push för godkända syntetiska mottagare med ReceptAPI av. Stäng tillfälliga jobb och städa bara de identifierade testposterna.

## Historikrensning i isolerad kopia

Fastställ förväntade rader från `mat_live_actual_dinners` per hushåll och Stockholmsveckans start. Jämför kompakt tabell och förväntade rader med `EXCEPT ALL` åt båda håll. Inga rader får skilja. Kontrollera saknade recept och okända rättgrupper innan någon vecka kvalificeras för rensning. Vid provet blockerade `meals_week_day_original_fkey` direkt radering av veckor. Ta därför bort berörda middagar före veckor och förslag i samma transaktion i den isolerade kopian. Kontrollera kaskader, slutliga middagars datum och namn, rättgrupper och repetitionsunderlag. Rulla tillbaka provet. Rör aldrig aktiva, framtida eller oklara veckor.

## Automatiska och publika kontroller

- Ordinarie CI för kandidatcommitten har 166 Vitest- och 47 Playwright-tester. [Kandidatens CI](https://github.com/pbengtsson74/matvalet/actions/runs/49851335596).
- Riktad återkörning av ReceptAPI, Auth/inbjudning, hushåll, planering, eget middagsval och historik gav 24 av 24 Vitest-tester.
- HTTPS- och SHA-256-kontroll mot Pages-commit `888c95492f1adef60aa4399c5d7fba638ffea1e8` passerade för 46 produktions- och stagingresurser samt 103 previewresurser. Main låg kvar på `c6d115653417cb98f6e1fc8b96a39a8f37275364`.
- Lokal PostgreSQL och PGlite använde syntetiska konton och data. Ingen verklig Auth-, Realtime-, Cron- eller pushverifiering kördes och inga externa API-anrop gjordes. Ingen ny kostnad.

## Kort Chromebook-prov efter staginguppgradering

- Kontrollera stagingadress och logga in som två testmedlemmar. Kontrollera att en annan familj och en återkallad medlem saknar åtkomst.
- Planera två framtida veckor, välj och bekräfta i separata sessioner och kontrollera att meny och handlingslista uppdateras.
- Registrera eget middagsval och manuell inköpsrad. Kontrollera synkronisering, separata hushåll samt att historiken visar faktiskt middagsval.
- Prova stagingpåminnelse och kontrollera att den öppnar staging. Kontrollera att testjobbet sedan är borttaget.

DEV-007D väntar på godkänd A–C i riktig staging och separat utvecklingsgodkännande.
