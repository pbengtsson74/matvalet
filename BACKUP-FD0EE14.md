# Produktionsbackup före Bengtssons Matval v1.0.0

Releasecommit är `fd0ee14dafc05c65595fc299a4898b7585f9ba44`. Förberedelserna finns separat från releasekoden. Kravet före merge är en lyckad verifiering, nedladdad krypterad backup och en separat sparad dekrypteringsnyckel.

## Lägg arbetsflödet i ett privat repository från Chromebook

GitHub kräver att ett manuellt arbetsflöde finns på repositoryts standardgren. Använd därför ett separat **privat** repository, exempelvis `matvalet-db-backup`. Arbetsflödet avbryter om det startas från en publik repo eller annan gren. Appens `main`, utvecklingsgren och releasecommit påverkas inte. Ett kort GitHub-hostat Linux-jobb och en artefakt som sparas i ett dygn ryms inom GitHub Free förutsatt ledig inkluderad kvot. Lämna extra betald förbrukning avstängd. [Manuella arbetsflöden](https://docs.github.com/en/actions/managing-workflow-runs/manually-running-a-workflow) · [GitHub Actions-kvoter](https://docs.github.com/en/billing/managing-billing-for-your-products/managing-billing-for-github-actions/about-billing-for-github-actions)

Om ett privat backup-repository ännu saknas:

1. Öppna [GitHub New](https://github.com/new), välj eget konto, namnet `matvalet-db-backup`, **Private**, och välj att lägga till en README så att `main` skapas.
2. I det nya repositoryt, välj **Add file → Create new file**. Skriv sökvägen `scripts/production-backup.py` i namnfältet. Kopiera filen [production-backup.py](scripts/production-backup.py) från ops-grenen via **Raw**, klistra in och välj **Commit changes** direkt till `main`.
3. Lägg också till [Supabases CA-certifikat](scripts/certs/supabase-prod-ca-2021.crt) på exakt sökväg `scripts/certs/supabase-prod-ca-2021.crt` via **Create new file**. Kopiera PEM-filen ordagrant med avslutande radbrytning. Gör sedan samma sak för `.github/workflows/production-backup.yml` med filen [production-backup.yml](.github/workflows/production-backup.yml). Kopiera filerna ordagrant. De innehåller inga hemligheter.
4. Kontrollera att repositoryt fortfarande visar **Private** och att standardgrenen bara innehåller förväntade filer. Kontrollera på kontots GitHub-sida för **Billing and licensing** att Actions-kvoten räcker och att en betald budget för extra användning är avstängd.

## Konfigurera GitHub i Chrome

1. Öppna **rätt produktionsprojekt** i [Supabase Dashboard](https://supabase.com/dashboard). Klicka **Connect → Connection String → Session pooler** och kopiera URI:n för **port 5432**, med användarnamn `postgres.<projektref>`. Använd session-läget för att hålla en exporterad ögonblicksbild öppen över hela dumpningen. [Supabase-anslutningar](https://supabase.com/docs/guides/database/connecting-to-postgres)
2. Spara [den lokala hjälpsidan](tools/backup-key.html) via GitHubs **Download raw file** och öppna filen i Chrome. Under **Bygg Session Pooler-anslutningen**, ange bara servernamnet från Supabase, projektets **Project Reference ID** och det **okodade** databaslösenordet. Välj **Bygg och kontrollera anslutningssträngen** och kopiera hela resultatet med Ctrl+C. Hjälpsidan arbetar lokalt utan nätverksanrop och kodar lösenordet en gång. Den verifierar URI-formatet. GitHub verifierar anslutningen när jobbet körs.
3. I **det privata backup-repositoryt**, öppna **Settings → Secrets and variables → Actions → Secrets → New repository secret**. Sätt **Name** till `MATVALET_BACKUP_DSN`. Klistra in hela URI:n i **Secret** och välj **Add secret**. Anslutningen använder TLS med verifierat värdnamn och Supabases officiella produktions-CA. Om det misslyckas avbryts körningen. Bevara verifieringen vid felsökning.
4. I den sparade hjälpsidan, välj **Skapa ny krypteringsnyckel**. Spara värdet i din lösenordshanterare innan du fortsätter. Skapa ett andra repository-hemligt värde med namnet `MATVALET_BACKUP_KEY` och klistra in den nya nyckeln. Nyckeln består av 32 slumpbyte kodade som 43 base64url-tecken. Använd en separat nyckel för den här backupen och spara den skild från backupfilen. Stäng hjälpsidan efteråt.
5. Under samma **Actions**-inställningar, öppna **Variables → New repository variable**. Sätt **Name** till `MATVALET_BACKUP_PROJECT_REF` och **Value** till produktionens 20 tecken långa Project Reference ID. Referensen är offentlig. Arbetsflödet jämför den med pooler-användarnamnet.

## Kör, ladda ned och städa

1. Öppna repositoryts **Actions → Säkerhetskopiera Matvalet v1.0.0 → Run workflow**. Välj standardgrenen och **Run workflow**. Kör utan felsökningsloggning. Verifieringsfel måste utredas innan nästa releaseåtgärd.
2. Öppna körningen och kontrollera att den är **Success** och att **Summary** innehåller **Verifierad backup för fd0ee14** samt SHA-256 för den krypterade filen. Ladda ned ZIP-filen under **Artifacts** på Chromebook. Öppna ZIP-filen i appen **Filer** och kopiera `production.dump.gpg` till en privat plats. Behåll nyckeln i lösenordshanteraren. Själva ZIP-filen och GPG-filen innehåller samma krypterade arkiv.
3. Bekräfta körningens länk och att du sparat den krypterade filen och nyckeln separat. Dela inte artefakten, lösenordet, URI:n, nyckeln eller en okrypterad dump.
4. När filen finns i privat förvar, använd papperskorgen vid artefakten på körningssidan, eller låt den förfalla efter ett dygn. Ta bort `MATVALET_BACKUP_DSN` och `MATVALET_BACKUP_KEY` under **Settings → Secrets and variables → Actions → Secrets**. Ta vid behov bort även projektvariabeln. Behåll kopian av nyckeln i lösenordshanteraren så länge backupen finns.

## Felsökning utan känsliga loggar

| Kod | Kontroll |
| --- | --- |
| DB01 | `MATVALET_BACKUP_DSN` saknas eller är tom. Kontrollera repositoryts **Actions Secrets**. |
| DB02 | `MATVALET_BACKUP_PROJECT_REF` saknas eller är ogiltig. Kontrollera repositoryts **Actions Variables**. Referensen ska ha 20 små bokstäver eller siffror. |
| DB03 | URI-formatet är fel. Använd hjälpsidan och kopiera hela resultatet, inklusive `postgresql://` och `/postgres`. |
| DB04 | Serveradressen är fel. Ange endast värdnamnet från Supabase Session Pooler i hjälpsidan. |
| DB05 | Porten saknas eller är fel. Session Pooler för backup använder 5432. |
| DB06 | Användarnamnet saknas eller har fel format. Hjälpsidan bygger `postgres.<projektref>`. |
| DB07 | Projektref i användarnamnet skiljer sig från Actions-variabeln. Använd samma produktionsprojekt i båda. |
| DB08 | Lösenordsdelen saknas. Bygg en ny URI med det okodade databaslösenordet. |
| DB09 | En lösenordsplatshållare finns kvar. Använd databasens faktiska lösenord. |
| DB10 | Lösenordet är ogiltigt URI-kodat. Mata in det okodade lösenordet i hjälpsidan. |
| DB11-DNS | Poolerns värdnamn kunde inte slås upp. Kontrollera servernamnet från Supabase och eventuella driftstörningar. |
| DB11-NETWORK | Nätverksanslutningen avvisades eller bröts. Kontrollera projektstatus och nätverksrestriktioner. |
| DB11-TIMEOUT | Anslutningen nådde tidsgränsen. Kontrollera driftstatus och nätverksåtkomst. |
| DB11-TLS-CA | Den lokala CA-filen saknas, har fel kontrollsumma eller kan inte läsas i containern. |
| DB11-TLS-CHAIN | Serverns certifikatkedja kunde inte verifieras mot Supabases officiella CA. |
| DB11-TLS-HOST | Certifikatet matchar inte Session Poolers värdnamn. Kopiera värdnamnet från rätt Supabase-projekt. |
| DB11-TLS-OTHER | Ett annat TLS-fel uppstod under handtryckningen. |
| DB11-AUTH | Autentiseringen avvisades. Kontrollera databaslösenordet från projektets anslutningsinställningar. |
| DB11-POOLER | Poolern känner inte igen användaren eller projektet. Kontrollera att Session Pooler-URI:n kommer från rätt projekt och region. |
| DB11-OTHER | PostgreSQL-klienten misslyckades med ett fel som inte kunde klassificeras säkert. Kontrollera Supabases driftstatus och att projektet är aktivt. |

Före anslutningen kontrollerar skriptet SHA-256 för Supabases officiella produktions-CA och att certifikatet kan läsas i containern. CA-filen monteras skrivskyddat och används explicit av PostgreSQL via `PGSSLROOTCERT` med `verify-full`. Certifikatet kommer från samma distributionsadress som Supabases Dashboard använder. [Supabases TLS-guide](https://supabase.com/docs/guides/platform/ssl-enforcement) · [Officiell CA-fil](https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt)

Valet **Testa TLS mot Session Pooler utan databaslösenord eller backup** kör OpenSSL och libpq mot exakt den konfigurerade endpointen med certifikat- och värdnamnsverifiering. Det gör ingen dump, skickar inget lösenord och laddar inte upp någon artefakt. Anslutningsdiagnostiken klassificeras internt. Loggen visar endast kod och felbeskrivning. Ofullständig export eller misslyckad verifiering har egna fel och laddar aldrig upp en artefakt som godkänd backup.

## Vad körningen verifierar

PostgreSQL-klienten är låst till den officiella Dockerbilden med `pg_dump` 18.7. Serverversionen kontrolleras före dump. `pg_dump` tar ett custom-format-arkiv från samma skrivskyddade, repeterbara ögonblicksbild som används till tabell- och radinventeringen. Exporten omfattar schema, sekvenser, ACL, RLS-definitioner och data i `auth` och `public`. Obligatoriska auth- och Matvalet-tabeller måste finnas. GnuPG krypterar med AES-256 och integritetsskydd. Körningen dekrypterar, kontrollerar att filerna matchar byte för byte, läser hela arkivet med `pg_restore` och jämför tabeller och radantal per tabell. Endast den verifierade krypterade filen laddas upp. Klartext ligger i runnerns privata minnesbaserade temporärkatalog och kommandoresultat som kan innehålla hemligheter eller data går inte till Actions-loggen.

## Återställning och avgränsning

Gör en provåterställning i en separat, privat miljö innan återställning mot produktion övervägs. Logga aldrig in med produktionskonton i en öppen testmiljö. Säkerhetskopiera den databas som ska ersättas före ändring. En behörig operatör kan på en betrodd dator göra följande utan att skicka nyckeln som kommandoradsargument:

```sh
umask 077
sha256sum production.dump.gpg
gpg --output production.dump --decrypt production.dump.gpg
pg_restore --list production.dump
```

Jämför hashvärdet med run-summary. För en isolerad teknisk provåterställning, förbered en tom och kompatibel PostgreSQL-miljö med nödvändiga Supabase-roller och tillägg. Återställ t.ex. med `pg_restore --exit-on-error --single-transaction --dbname='<isolerat testmål>' production.dump`, med anslutningshemligheten separat i ett betrott lokalt autentiseringslager. Kontrollera tabeller, radantal, sekvenser, RLS/behörigheter, auth-konton och Matvalets historik. Radera klartexten när provet är avslutat.

Ett nytt Supabase-projekt har redan hanterade `auth`-objekt. Gör en granskad selektiv återställning med arkivets innehållslista, kompatibla ägare och behörigheter samt Supabases migrationsanvisningar. Kör aldrig en generell `--clean` mot den befintliga produktionen. Databasroller och globala inställningar, Storage-buckets och deras filer, Edge Functions, projekt- och Auth-inställningar, JWT-/API-nycklar, Edge Secrets, Vault, Cron/pg_net, Realtime-publikationer och eventuella andra scheman kräver separat dokumentation eller export. Webhooks, schemaläggning och tidigare auth-sessioner ska bedömas separat innan de återaktiveras. [Supabase backup och återställning](https://supabase.com/docs/guides/platform/backups) · [Projektmigrering](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)
