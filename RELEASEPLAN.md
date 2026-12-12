# Samlad releaseplan · Bengtssons Matval v1.0.0

Planen gäller efter uttryckligt releasegodkännande. Draft PR #2 ligger kvar tills dess. Ingen extra driftkostnad accepteras.

## Status och releasebeslut

| Krav | Underlag | Återstår |
| --- | --- | --- |
| MAT-018 | Manuellt godkänd 8/8 i förhandsvisningen. Manuell planering kontrollerad med mockad backend. | Verklig Web Push och Cron efter release enligt godkännandet. Åtgärder vid driftfel i v1.0.1. |
| MAT-017 | Receptbyte, slumpning bland dagens befintliga alternativ och bevarad röst har teststöd. AI- och reservvalidering kontrollerar ingrediensbegränsningar vid generering. | Familjens sluttest. Äldre förslag kan ha skapats med tidigare preferenser. Kontrollera alltid aktuell ingredienslista och produktmärkning. |
| MAT-012 | Produktkontrakt, gratiskvot och felvägar har dokumentgranskats och testats med mockade svar. | Verklig autentisering, lokal butikstäckning och verklig priskalkyl i separat Free-projekt. Om Primat ska aktiveras först efter release krävs ett separat besked om detta. |
| MAT-003 | Två kontons röster, utslagsröst och personlig historik omfattas av befintliga automatiserade tester. | Sluttest i [SLUTTEST.md](SLUTTEST.md). |
| MAT-008 | Beständig Supabase-session, förnyelse, återkallelse och utloggning omfattas av Playwright. | Fysisk installerad PWA på Android, iPhone och Chromebook. |

## Inför godkänd publicering

1. Kontrollera CI på exakt commit och genomför återstående tillämpliga punkter i [SLUTTEST.md](SLUTTEST.md). Kontrollera Free-planerna för Supabase, Cloudflare och Primat samt de dokumenterade gränserna för schemat. [Kostnadskalkyl](MAT-018.md#kostnad-och-gränser)
2. Säkra återställningsunderlaget före någon produktionsändring. Spara nuvarande publicerade frontendfiler inklusive service worker, versionsreferensen till den nu körda Edge Function och en databasbackup via projektägarens tillgängliga kostnadsfria rutin. Sätt ett kort underhållsfönster för migrering och publicering. Kontrollera att familjen kan undvika samtidiga redigeringar och att en aktiv röstning går att slutföra före fönstret.
3. I målprojektet kontrollera vilka migrationer som redan tillämpats. `202612110001_matvalet.sql` är basen för v0.1.0. För ett redan installerat v0.1.0-projekt kontrolleras och körs endast saknade migrationer i ordning: `202612110002_planning.sql`, `202612110003_price_book.sql`, `202612110004_week_navigation.sql`, `202612110005_schedule.sql`. För en tom testdatabas körs alla fem. Kör aldrig basmigrationen igen i en befintlig databas. Verifiera i testdatabas först. [Migrationer](supabase/migrations)
4. Förbered serverkonfiguration enligt tabellen nedan. Lämna Cron och Web Push oaktiverade under själva uppgraderingen. Vid utebliven Primat-åtkomst används reservpriser om detta har godkänts inför release.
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

Efter publicering, kör [aktiveringsskriptet](scripts/activate-schedule.sql) enligt [MAT-018-guiden](MAT-018.md). Verifiera riktig push med två enheter och verkliga Cron-körningar enligt uppföljningen i [SLUTTEST.md](SLUTTEST.md). Aktivera Primat med den serverlagrade nyckeln och verifiera prisunderlagets källa och aktualitet vid nästa behöriga generering. [Primat-verifiering](PRIMAT-VERIFIERING.md)

## Återställning

- **Cron eller push strular:** avaktivera jobbet `matvalet-schedule` i Supabase Cron. Stoppa den omedelbara signalen genom att ta bort triggern `mat_signal_ready` på `public.mat_ready_events` i SQL Editor. Vid behov ta bort den privata VAPID-nyckeln från Edge Secrets. Manuell generering och röstning finns kvar. Återaktivera via aktiveringsskriptet efter rättning.
- **Primat strular:** inaktivera prisuppdateringen genom att ta bort `PRIMAT_API_KEY` från Edge Secrets. Befintliga härledda priser kan fortfarande användas, därefter reservpriser där underlag saknas. Spara nyckeln säkert om den ska återställas.
- **App eller Edge Function strular:** pausa Cron. Återpublicera den sparade, verifierade frontendversionen tillsammans med den isolerade förhandsvisningen och återställ Edge Function från den sparade referensen. Återställ samtidigt motsvarande hashmanifest. Om v0.1.0 ska användas med den nyare databasen måste RPC-beteendet verifieras och vid behov återställas från föregående version enligt [ETAPP-2.md](ETAPP-2.md). Återställ inga tabeller blint. Vid behov av databasåterställning, säkra först alla nya röster och liständringar som kan påverkas och inhämta godkännande.
