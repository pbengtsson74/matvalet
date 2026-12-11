# Installera Bengtssons Matval från en Chromebook

Allt görs i webbläsaren. För det här familjeflödet används gratisplanerna i Supabase, Cloudflare Workers AI och GitHub. Ha källkoden från leveransen tillgänglig. Nycklar och lösenord skrivs endast i respektive leverantörs inställningar.

## 1. Förbered GitHub Pages

1. Kontrollera att repositoryt heter `pbengtsson74/matvalet` och att synligheten är **Public**. Det räcker med GitHub Free för Pages och Actions i ett publikt repository.
2. Öppna **Settings → Pages → Build and deployment** och välj **GitHub Actions** som källa. Du kan fylla i tjänsteinställningarna nedan medan pull requesten är öppen.
3. Vänta med att slå ihop pull requesten och köra publiceringsflödet tills du uttryckligen har godkänt releasen. CI på pull requesten kör tester och bygger appen utan att publicera.

GitHubs publicerade standardadress för det här repositoryt blir `https://pbengtsson74.github.io/matvalet/` när publiceringen lyckas. Den adressen används i resten av guiden. Vid privat källkod kan **Cloudflare Pages Free → Connect to Git** användas, med byggkommando `npm run build`, utdatamapp `dist` och samma publika byggvariabler. Använd då Cloudflare Pages-adressen i stället. [GitHub New](https://github.com/new) · [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) · [Cloudflare Pages](https://developers.cloudflare.com/pages/framework-guides/deploy-a-vite3-project/)

## 2. Skapa Supabase Free-projektet och de två kontona

1. Välj **New project** i Supabase, välj **Free** och en EU-region. Skapa ett starkt, unikt databaslösenord och spara det i lösenordshanteraren.
2. I **SQL Editor → New query**, öppna [SQL-migreringen](supabase/migrations/202612110001_matvalet.sql) i ditt repository, kopiera hela innehållet och kör det som en fråga. Under **Table Editor** ska bland annat `families`, `weeks` och `shopping` visas.
3. I **Authentication → URL Configuration**, sätt **Site URL** till appens fullständiga adress. Lägg samma adress i **Redirect URLs**.
4. Den inbyggda e-posttjänsten är begränsad till projektteamets adresser. För familjens två konton kan du använda **Authentication → Users → Add user → Create user**. Skapa ett konto per e-postadress, välj **Auto Confirm User** för de adresser du känner till och använd ett unikt långt lösenord åt varje person. Dela bara den berörda personens lösenord privat. Stäng av öppna registreringar i **Authentication → Sign In / Providers** när kontona är skapade. Inbjudan till familjen görs sedan separat i Bengtssons Matval.
5. Om ni redan har en kostnadsfri SMTP-leverantör och vill ha självregistrering kan ni konfigurera den i Supabase, behålla obligatorisk e-postbekräftelse, möjliggöra registrering och sätta `VITE_OPEN_SIGNUP=true`. Vid den rekommenderade privata uppsättningen lämnas den variabeln av eller tom.

Om projektet pausas, öppna Supabase och välj att återställa projektet. För ett konto som tappat åtkomsten kan projektägaren använda Auth-administrationen. [Supabase Dashboard](https://supabase.com/dashboard) · [Supabase e-post och SMTP](https://supabase.com/docs/guides/auth/auth-smtp)

## 3. Konfigurera AI inom gratisnivån

1. Skapa eller använd ett Cloudflare-konto som kör **Workers Free**. Öppna **Workers AI** och kopiera kontots id. Behåll Free-planen så att anrop över fria kvoten misslyckas.
2. Skapa en API-token för Workers AI. Välj behörigheterna **Workers AI – Read** och **Workers AI – Edit** enligt leverantörens REST-guide och begränsa token till det egna kontot. På Cloudflare-sidan för Workers AI kan du också starta från mallen för Workers AI-token. Kopiera token direkt till Supabase enligt nästa steg.
3. Under Supabase **Edge Functions → Secrets**, skapa `CLOUDFLARE_ACCOUNT_ID` och `CLOUDFLARE_AI_TOKEN`. Lägg till `MATVALET_ORIGIN` med `https://pbengtsson74.github.io` utan sökväg eller avslutande snedstreck. För Cloudflare Pages använder du domänens origin från din `pages.dev`-adress.
4. Vid reservdrift kan Cloudflare-hemligheterna lämnas tomma. Funktionen `generate` behövs även då för att publicera filtrerade reservförslag.

Bengtssons Matval använder Cloudflare eftersom Gemini kräver betald användning för en API-klient som tillgängliggörs för familjen inom EES. Ingen Gemini-nyckel behövs. [Workers AI REST API](https://developers.cloudflare.com/workers-ai/get-started/rest-api/) · [Geminis villkor](https://ai.google.dev/gemini-api/terms)

## 4. Förbered publiceringen utan terminal

1. I Supabase **Project Settings → API Keys**, hämta **Project URL** och den **publicerbara** nyckeln som börjar med `sb_publishable_`. Kopiera **Project Reference ID** från projektinställningarna.
2. I GitHub **Settings → Secrets and variables → Actions → Variables** skapar du följande variabler.

   | Variabel | Värde |
   | --- | --- |
   | `VITE_SUPABASE_URL` | Projektets URL, till exempel `https://DITT_PROJEKT.supabase.co` |
   | `VITE_SUPABASE_PUBLISHABLE_KEY` | Projektets publicerbara nyckel |
   | `MATVALET_SUPABASE_REF` | Projektets Reference ID |
   | `VITE_OPEN_SIGNUP` | Valfri, `true` endast vid avsiktlig självregistrering |

3. För att GitHub ska kunna driftsätta Edge Function, skapa en tillfällig **Supabase Personal Access Token** i Supabase kontoavdelning **Access Tokens**. Lägg token i GitHub **Secrets → New repository secret** som `SUPABASE_ACCESS_TOKEN`. Lägg aldrig en Supabase-servernyckel i en `VITE_`-variabel.
4. Efter godkänd release och sammanslagen PR, öppna **Actions → Publicera Matvalet → Run workflow**. Välj `main` och markera både GitHub Pages och driftsättning av Edge Function vid första körningen. Kör arbetsflödet. Efter en lyckad körning finns webbadressen under GitHubs environment **github-pages** och funktionen `generate` under **Edge Functions** i Supabase.
5. Om webbappen publiceras på Cloudflare Pages, avmarkera GitHub Pages i det manuella arbetsflödet och markera att Edge Function ska driftsättas. Låt Cloudflare bygga webbappen från huvudbranchen. När funktionen är driftsatt kan du ta bort GitHub-hemligheten och återkalla den tillfälliga Supabase-token. Vid en senare funktionsuppdatering skapar du en tillfällig token igen. För en publicering som enbart gäller webbgränssnittet lämnar du rutan för backend tom.

CI laddar inte upp några byggartefakter. Publiceringsflödet behåller Pages-artefakten i en dag och städar sedan ned till högst två Pages-artefakter.

Funktionskonfigurationen använder `verify_jwt=false` för gatewayns äldre signaturkontroll. Edge Function kontrollerar användarens token med Supabase Auth och databasen kontrollerar medlemskap före generering. Behåll den inbyggda verifieringen i koden.

## 5. Anslut familjen och installera på telefonerna

1. Öppna den publicerade adressen och logga in med första kontot. Välj **Skapa familj**.
2. Öppna **Inställningar → Familj → Skapa inbjudan** och kopiera engångslänken. Skicka den privat till den andra personen. Länken gäller i 72 timmar.
3. På den andra telefonen öppnar medlemmen länken, loggar in med sitt eget konto och ansluter med sitt visningsnamn. Spara bådas matpreferenser. Om det redan finns förslag kan administratören skapa om dem innan den första rösten lagts.
4. **Android**. Öppna i Chrome. Välj **Installera app** eller **Lägg till på startskärmen** i menyn.
5. **iPhone**. Öppna i Safari. Välj **Dela → Lägg till på hemskärmen**.
6. Följ checklistan i [SLUTTEST.md](SLUTTEST.md).

## Felsökning

| Symtom | Kontroll |
| --- | --- |
| Appen visar Förhandsvisning | Kontrollera att båda publika Supabase-variablerna fanns när Pages-bygget kördes. Kör publiceringen igen. |
| Inloggning misslyckas | Kontrollera att kontot skapats och bekräftats i Supabase. Kontrollera att projektet är aktivt och URL:erna korrekta. |
| Inbjudan går inte att använda | En länk kan bara förbrukas en gång, ersätts av en ny länk och upphör efter 72 timmar. Be skaparen att utfärda en ny. |
| Inga matförslag | Kontrollera Edge Function, `MATVALET_ORIGIN` och att funktionen ligger i samma projekt. Vid för få reservrecept, kontrollera max tillagningstid och matbegränsningarna. Behåll allergibegränsningarna. |
| Bara reservrecept | Kontrollera Workers AI-token, kontots gratisgräns och appens AI-inställning. En avvisad receptuppsättning ersätts också av reservrecept. |
| Ändring syns sent på den andra enheten | Öppna appen på den enheten så att den återupptar uppdateringen. Varje sparad ändring kräver en serverbekräftelse. |
| Gammal version på telefonen | Stäng samtliga flikar och installerade fönster för Bengtssons Matval och öppna appen igen. |
