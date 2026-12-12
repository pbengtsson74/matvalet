# Samlad releaseplan · Bengtssons Matval v1.0.0

Planen gäller efter uttryckligt releasegodkännande. Draft PR #2 ligger kvar tills dess. Ingen extra driftkostnad accepteras.

## Status och releasebeslut

Se [status för samtliga 18 krav](RELEASESTATUS.md). Begär ett samlat godkännande efter godkänd CI för releasecommit. Verklig Primat-autentisering är godkänd för kontroll vid produktionsstart. Installerade enheter samt verklig Cron- och pushdrift följs upp under familjens tre första veckor.

## Inför godkänd publicering

1. Kontrollera CI på exakt commit och genomför återstående tillämpliga punkter i [SLUTTEST.md](SLUTTEST.md). Kontrollera Free-planerna för Supabase, Cloudflare och Primat samt de dokumenterade gränserna för schemat. [Kostnadskalkyl](MAT-018.md#kostnad-och-gränser)
2. Säkra återställningsunderlaget före någon produktionsändring. Spara nuvarande publicerade frontendfiler inklusive service worker, versionsreferensen till den nu körda Edge Function och en databasbackup via projektägarens tillgängliga kostnadsfria rutin. Sätt ett kort underhållsfönster för migrering och publicering. Kontrollera att familjen kan undvika samtidiga redigeringar och att en aktiv röstning går att slutföra före fönstret.
3. I målprojektet kontrollera vilka migrationer som redan tillämpats. `202612110001_matvalet.sql` är basen för v0.1.0. För ett redan installerat v0.1.0-projekt kontrolleras och körs endast saknade migrationer i ordning: `202612110002_planning.sql`, `202612110003_price_book.sql`, `202612110004_week_navigation.sql`, `202612110005_schedule.sql`, `202612110006_recipe_changes.sql`. För en tom testdatabas körs alla sex. Kör aldrig basmigrationen igen i en befintlig databas. Verifiera i testdatabas först. [Migrationer](supabase/migrations)
4. Förbered serverkonfiguration enligt tabellen nedan. Lämna Cron och Web Push oaktiverade under själva uppgraderingen. Behåll den redan sparade Primat-nyckeln. Vid fel används senast fungerande prisunderlag eller reservpriser.
5. Efter godkännande: slå samman Draft PR #2 och kör **Actions → Publicera Matvalet** från `main` med både backend och Pages. Backend måste vara klar innan frontend publiceras. Förhandsvisningen kopieras från `pages-preview-assets`. Byt produktionsmanifestet för framtida **Publicera isolerad förhandsvisning** till SHA-256-värden för den verifierade v1.0.0-publiceringen innan nästa förhandsvisningskörning. Fram till dess ska det separata arbetsflödet inte köras mot den gamla ögonblicksbilden.
6. Verifiera manuell planering med två användare, att privata röster är dolda före fastställande, portions- och butiksexport samt att förhandsvisningens lagring och service worker fortfarande är isolerade. Skapa versionstagg och release först när releasegodkännandet även omfattar det.

## Serverhemligheter och aktivering

| Plats | Namn | Användning |
| --- | --- | --- |
| GitHub Actions | `SUPABASE_ACCESS_TOKEN` | Tillfällig behörighet vid godkänd driftsättning av Edge Function. Rotera eller återkalla efter användning. |
| GitHub Actions-variabler | `MATVALET_SUPABASE_REF`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` | Referens och publika frontendvärden. Använd befintlig inställning för registrering. |
| Supabase Edge Secrets | `MATVALET_ORIGIN`, `MATVALET_APP_URL` | Produktionsorigin respektive fullständig appadress med avslutande snedstreck. |
| Supabase Edge Secrets | `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_AI_TOKEN` | Befintlig Workers AI Free. Reservrecept används vid avbrott. |
| Supabase Edge Secrets | `PRIMAT_API_KEY` | Verklig prisintegration efter verifierad aktivering. |
| Supabase Edge Secrets | `MATVALET_CRON_SECRET`, `MATVALET_VAPID_PUBLIC`, `MATVALET_VAPID_PRIVATE`, `MATVALET_VAPID_SUBJECT` | Schemaläggning och Web Push enligt aktiveringsguiden. |
| Supabase Vault | `matvalet_schedule_url`, `matvalet_schedule_secret` | Edge Function-adress och samma värde som `MATVALET_CRON_SECRET`. |

Efter publicering, kör [aktiveringsskriptet](scripts/activate-schedule.sql) enligt [MAT-018-guiden](MAT-018.md). Verifiera riktig push med två enheter och verkliga Cron-körningar enligt uppföljningen i [SLUTTEST.md](SLUTTEST.md). Verifiera prisunderlagets källa och aktualitet med den befintliga serverlagrade Primat-nyckeln vid nästa behöriga generering. [Primat-verifiering](PRIMAT-VERIFIERING.md)

## Återställning

- **Cron eller push strular:** avaktivera jobbet `matvalet-schedule` i Supabase Cron. Stoppa den omedelbara signalen genom att ta bort triggern `mat_signal_ready` på `public.mat_ready_events` i SQL Editor. Vid behov ta bort den privata VAPID-nyckeln från Edge Secrets. Manuell generering och röstning finns kvar. Återaktivera via aktiveringsskriptet efter rättning.
- **Primat strular:** inaktivera prisuppdateringen genom att ta bort `PRIMAT_API_KEY` från Edge Secrets. Befintliga härledda priser kan fortfarande användas, därefter reservpriser där underlag saknas. Spara nyckeln säkert om den ska återställas.
- **App eller Edge Function strular:** pausa Cron. Återpublicera den sparade, verifierade frontendversionen tillsammans med den isolerade förhandsvisningen och återställ Edge Function från den sparade referensen. Återställ samtidigt motsvarande hashmanifest. Om v0.1.0 ska användas med den nyare databasen måste RPC-beteendet verifieras och vid behov återställas från föregående version enligt [ETAPP-2.md](ETAPP-2.md). Återställ inga tabeller blint. Vid behov av databasåterställning, säkra först alla nya röster och liständringar som kan påverkas och inhämta godkännande.


## Före migrering från Chromebook

I Supabase **SQL Editor**, använd en ny fråga för att kontrollera målprojektets schema:

```sql
select
  to_regclass('public.families') as bas,
  to_regclass('public.planning_pauses') as planeringsuppehall,
  to_regclass('public.mat_price_book') as primat,
  to_regprocedure('public.mat_change_pause(uuid,jsonb)') as veckonavigering,
  to_regclass('public.mat_schedule') as cron_push,
  to_regprocedure('public.mat_claim_recipes(uuid,boolean,boolean,date,boolean,integer,integer,jsonb)') as receptbyte;
```

För migration 004 delar två versioner funktionssignatur. I **Database → Functions** ska `mat_snapshot` normalisera begärd vecka med `date_trunc`, och `mat_change_pause` returnera `firstChanged` och `lockedWeeks`. Kontrollera även den tidigare migrationsjournalen om den finns. Vid delvis tillämpad migration, jämför definitionerna innan någon ny SQL körs.

På Free kan den behöriga operatören ta en logisk databasbackup från sin arbetsmiljö och förvara den privat. Projektägaren behöver tillhandahålla en godkänd anslutning utan att klistra in lösenord eller anslutningssträng i chatten. Ta även en lokal kopia av produktionsfilerna för snabb återställning. Projektägaren kan göra resterande aktivering i Supabase och GitHub i Chrome, inklusive nyckelgenerering med den lokala HTML-filen i [MAT-018](MAT-018.md). Ta befintliga konton, familjer och sparade veckor som referens före och efter uppgraderingen.

Vid flytt till v1.0.0 behålls samma produktionsadress, app-id och Supabase-projekt. Stäng alla öppna flikar och installerade fönster efter publicering och öppna igen för att låta den nya service workern ta över. Förhandsvisningens lagring och cache har separata namn.
