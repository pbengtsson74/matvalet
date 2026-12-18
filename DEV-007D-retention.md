# DEV-007D · Slutförd klientretention inför ReceptAPI

**Rekommendation: NO-GO för aktivering i staging tills de operativa kontrollerna nedan är klara.** Projektet har godkänt att behålla inköpsflödet med dokumenterad licensosäkerhet. Klientkorrigeringen är lokal. Behåll `RECEPTAPI_RETENTION_READY=false`.

Startcommit `ae35ae80fe0a639b228ae271459b89880dc242bd`. Stagingprojekt `xwuuwqkiqlntxjepmawg`, rapporterad publiceringscommit `3c941cba2b5517fee4b400a0e93b494a37cdafd6`. Inga ändringar av staging, backuprepo, produktion eller PR #7. Ingen Actions-körning eller verklig ReceptAPI-trafik.

## Klientkontroll och ändringar

- Vid inläsning, tidsgräns, återkomst till fliken, `pageshow` och återanslutning saneras utgångna eller redan spärrade recept i aktiv snapshot. Detaljer, instruktioner, ingredienser och leverantörsmetadata tas bort från appens aktuella minnestillstånd. Maträttens faktiska namn och datum bevaras. En öppen receptdialog stängs och en inaktuell kostnad visas som okänd.
- När ett recept spärrats räknas automatiska inköpsrader om från giltiga, valda recept. Samma vara kan alltså finnas kvar med en lägre giltig mängd. Manuella varor bevaras oförändrade. För säkert matchade automatiska rader bevaras Köpt/Hemma och andra statusmarkeringar när nyckel, mängd och enhet stämmer. Anpassade automatiska mängder och särredovisade inköpsmängder kan behöva anges på nytt eftersom en gammal sammanslagen rad saknar säkert ursprung.
- Öppen inköpsexport och varuredigering stängs när recept blir otillgängliga. Vanlig kopiering, Coop-text och Willys produktnamn använder samma filtrerade inköpsunderlag; knapptryck kontrollerar tidsgränsen igen. Exportformat, butikslänkar och urvalsfiltret bevaras. Listan visar den befintliga klickbara attributionen när minst en synlig automatisk rad härleds från ett giltigt externt recept.
- Klientens Supabase-fetch använder `no-store`. Riktig receptdata sparas inte i localStorage, sessionStorage, IndexedDB eller appens Service Worker-cache. Service Worker sparar statiska filer och lokala bilder. Preview sparar syntetiska testdata separat. En suspenderad flik kan först saneras när JavaScript får köra igen. Minneskontrollen gäller appens åtkomliga tillstånd, inte forensisk nollställning av webbläsarens minne. Text som redan kopierats eller klistrats in i annan tjänst kan inte återkallas.
- Servern har fortfarande ansvar för fysisk rensning. Klientkontrollen skyddar när servern är sen, levererar en spärrad sammanfattning med gamla inköp eller när uppdatering misslyckas offline. Historik-RPC:n exponerar faktiskt namn, datum och intern rättgrupp utan fullständigt recept.

## Beslutad licenstolkning

Produktägaren har försökt kontakta ReceptAPI. Kontaktvägarna fungerade inte och e-posten studsade. Projektet tolkar individuella inköpslistor med produktnamn och mängder för privat hushållsanvändning som en användarfunktion inom planeringen. De används inte som en återdistribuerad receptbank. Det finns inget uttryckligt leverantörsgodkännande för exporten.

De granskade publika villkoren, gällande från 11 december 2026, förbjuder vidare delning av data som datamängd, fil eller eget API (§ 3). De skiljer faktauppgifter som ingredienser och mängder från omskrivna recepttexter (§ 6) och kräver attribution där data används på Free (§ 4). Ingen bestämmelse nämner uttryckligen en enskild härledd inköpslista eller utbyte med Willys eller Coop. Förbudets räckvidd är därför osäker, särskilt vid inklistring till extern tjänst. Appen exporterar ingen beskrivning, instruktion, slug, allergendata eller receptfil. Kvarstående licensosäkerhet ska ingå i aktiveringsbeslutet och omprövas om leverantören publicerar ett förtydligande. [ReceptAPI-villkor, §§ 3–6](https://receptapi.se/villkor)

## Backup och återställning

Produktägaren har verifierat SHA-256 på Chromebook för rollbackkopian från före aktivering. Den innehåller enligt det verifierade underlaget inget ReceptAPI-innehåll.

- Fil `matvalet-staging-20261217T165141Z.dump.gpg`.
- SHA-256 `0307c220d5f8a9a399003334a37c696abb7f15453d76bb2eda6a49b33c871e99`.
- Förvara kopian krypterad och nyckeln separat fram till godkänd release. Radera kopian senast sju dagar därefter om inget dokumenterat återställningsbehov kvarstår. Tillfälliga kopior raderas efter verifieringen.
- Framtida kopior med externt innehåll får sparas i högst 24 timmar, eller kortare när återstående retention eller en borttagningsfrist kräver det. Håll kryptering och nyckelförvaring separata. Registrera alla kontrollerbara kopior, inklusive lokala nedladdningar, med ägare och raderingsdeadline.
- Återställ nätverksisolerat. Håll klienter, Cron, nyckel och extern hämtning avstängda. Rensa potentiellt externt innehåll med `public.mat_receptapi_cleanup(array[]::text[],false,true)` före klientåtkomst. Kontrollera efteråt recept, ingredienser, cache, arkiv och automatiska inköpsrader samt att manuella varor och faktiska middagar kvarstår. Förfallna eller borttagna recept får inte återinföras från en äldre kopia.

**Bedömning av befintligt verktyg.** Det använder krypterad GPG AES-256, separat nyckel, SHA-256, okrypterade arbetsfiler i RAM, nätverksisolerad provåterställning och ett dygns Actions-retention. Det kan användas för en verifierat externfri kopia med manuell gallring enligt ovan. Ett dygn i Actions tillämpar inte tidigare receptdeadline, gallrar inte Chromebook och rensar inte en återställd databas före öppning automatiskt. [Privata backupflödet](https://github.com/pbengtsson74/matvalet-db-backup/blob/262624aa2bd904bf2154cefcba7e4940848590bf/.github/workflows/dev007-staging-backup.yml)

**Minimal ändringsplan vid separat godkännande.**

1. Lägg en förkontroll i stagingbackupen som före publicering avvisar snapshot med externt innehåll om kortaste giltiga gallringstid inte kan garanteras för varje kopia. Kontrollera från samma snapshot inklusive receptdetaljer, extern cache och arkiv. Vid behov framställ en externfri backup från rensad isolerad kopia och verifiera bevarad appdata.
2. Lägg till ett uttryckligt återställningsläge i det privata flödet. Efter restore och före all klientåtkomst körs cleanup och den syntetiskt beprövade efterkontrollen. Om en kontroll misslyckas förblir kopian isolerad. Registrera deadline och verifierad borttagning av eventuella kortlivade krypterade kopior. Skapa aldrig ett extra arkiv som arbetsartefakt.
3. Verifiera med redan installerade verktyg och syntetiska data innan ändringen övervägs för verklig staging. Befintligt backuprepo förblir orört i denna etapp.

Supabase beskriver återställningsbara dagliga backuper för betalda planer och rekommenderar regelbundna exporter för Free. Dokumentationen styrker ingen selektiv radering eller exakt fysisk retention för eventuella interna Free-kopior. Bedöm detta skriftligt med leverantören eller dokumentera hur leverantörens faktiska retention ryms i policyn innan extern data lagras. [Supabase Backups](https://supabase.com/docs/guides/platform/backups)

## Testbevis och samlad driftsättningsordning

Typkontroll och lint passerade. **11 Vitest** verifierade bland annat recepturval med intern reserv, SQL-rensning, historik, härledda mängder och exportformat. **7 Playwright** passerade, däribland utgång i öppen dialog och export under nätverksbortfall, återanslutning mot oförändrad syntetisk källdata samt attribution och urklipp före och efter gränsen. Isolerad PostgreSQL-provåterställning kördes på nytt. `EXCEPT ALL` stämde åt båda håll, och efter rensning före appåtkomst bevarades manuella inköpsrader och faktiska middagar.

Ändrade filer: `src/recipe-retention.ts`, `src/main.tsx`, `supabase/functions/_shared/pricing.ts`, `tests/recipe-retention.test.ts`, `tests/food-images.spec.ts` och denna rapport. Slutcommit anges i leveransrapporten. Commiten stannar lokalt.

1. Granska den lokala ändringen och kontrollera att den privata rollbackkopian finns kvar enligt produktägarens verifiering. Stäng driftblockerarna för backupgallring, rensning före återöppning och eventuell leverantörshanterad retention.
2. Efter separat godkännande, bygg stagingkandidaten med befintliga staginginställningar. Ändringen kräver ingen SQL-migration. Den delade prisändringen gäller hur klienten summerar bortfall, ingen ny Edge Function behövs för den här klientändringen. Publicera endast staginginnehåll från verifierad källcommit. Kontrollera produktion och preview före och efter och dokumentera rollbackcommit.
3. I staging med flaggan fortsatt av, gör riktat omtest med syntetiska data. Kontrollera att Cron faktiskt rensar och att fel är synliga och åtgärdas separat. En lyckad push visar inte att rensningen lyckats.
4. Efter nytt uttryckligt GO, kontrollera att det finns en giltig Free-nyckel och att staging har 21 dagars retention, cache av samt 90+10 per UTC-dygn. Verifiera därefter integrationen stegvis med katalogen som reserv. Aktivering ingår inte i denna etapp.

**Kvarstående stoppunkter:** verifierad driftpolicy för varje backupkopia och leverantörshanterad lagring, verifierad rensning som del av verklig återställningsprocedur före klientåtkomst, samt separat stagingkontroll och aktiveringsbeslut. Licensosäkerheten för export är dokumenterad och accepterad som projektets tolkning, utan leverantörens uttryckliga godkännande.

## Normalisering och träffgrad i staging

Kandidat `66aa258` accepterar entydiga enhetsnamn, decimalformat, antal
som uttrycks i råtexten och förpackningsvikt när den uttryckligen anges per
förpackning. Ingredienser angivna som portioner eller med oklara mängder
underkänns fortfarande. Ett begränsat urval rena kryddor visas separat när
källan saknar exakt mängd eller anger en nypa. De ingår i restriktionsnycklarna
men skalas och exporteras inte. Ett fåtal granskade källtitlar knyts till
befintliga rättgrupper med både leverantörens ID och förväntad titel.

Samma riktade urval av 13 verkliga recept gav 0 godkända före och 3 efter
(23 %). Urvalet innehöll flera rättfamiljer och valdes för att undersöka
formatavvikelser. Det är ingen uppskattning av hela leverantörens katalog.
Det autentiserade stagingprovet gav 3 godkända och 3 förstaval med
kompatibla syntetiska inställningar på 6 API-anrop. Standardinställningarna
gav 0 externa förstaval i detta prov. Inga veckoförslag sparades vid provet.

179 Vitest- och 7 Playwright-tester passerade, liksom typkontroll och lint.
Verifieringen täckte prioritering, portioner, receptvy, inköp, källhänvisning,
restriktioner och retention. Produktions- och previewfilerna är identiska
utanför staging i Pages-committen och sex publika kontrollsummor matchade.
[Stagingprov](https://github.com/pbengtsson74/matvalet-db-backup/actions/runs/50294273895)

**GO för fortsatt stagingtest. NO-GO för produktionsaktivering** eftersom ett
användbart utbud med standardinställningarna ännu saknar verifiering.

## Hushållsanpassat urval före detaljanrop

I det tidigare provet spärrade fiskregeln laxpastan, 40-minutersgränsen
spärrade pannkakorna (45 minuter) och den granskade riskmarkeringen för
soja i stekfläsket spärrade raggmunken via regeln för bönor.
[ReceptAPI:s OpenAPI-specifikation](https://receptapi.se/openapi.json) listar
fritext, kategori, tagg, ingrediens och sidindelning. Maximal tillagningstid,
hushållsregler och historik filtreras lokalt. Listtiden och rättgruppen
kontrolleras före detaljanrop. Okända ingredienser och allergener kontrolleras
fortfarande med hela receptet. Söktermerna hämtas ur en fast lista och
roteras mellan veckor. Urvalet tar hänsyn till vilka kategorier som kan
erbjudas, och prioriterar hushållets ofta valda kategorier när de är möjliga.

Stagingprovet med standardinställningarna gav 0 externa och 8 interna
förslag. De två listanropen gav 19 respektive 11 träffar med HTTP 200.
Ingen träff passerade till detaljhämtning. Inget sparades från provet.
Vecka 53 hade fortfarande sina åtta katalogförslag efteråt. 182 tester,
typkontroll och lint passerade.

**NO-GO för produktionsaktivering som huvudsaklig källa.** Förfiltret
begränsar kostnaden vid noll användbara recept. Ett större granskat utbud
av recept som klarar standardinställningarna återstår att visa.
[Stagingprov](https://github.com/pbengtsson74/matvalet-db-backup/actions/runs/50299286675)

## Avslutande utvärdering för v2.0.0

Bas `e9b986e`. Kandidat `0633a40` provar okända titlar enbart i en
tillfällig stagingrutt. Ingredienser, mängder, prisunderlag och allergener
måste fortfarande kunna valideras. En okänd rätt kräver en entydigt
klassificerad animalisk råvara eller positiv vegetarisk märkning med
granskade ingredienser. Kombinationen av kategori och normaliserad
ingrediensuppsättning ger samma identitet vid byte av titel, artikel-ID
eller ingrediensordning. En entydigt identisk intern rätt använder sin
befintliga grupp. Närliggande recept med olika ingrediensuppsättning är
fortfarande svåra att identifiera som samma rätt. Ingen försöksdata sparades
och stagingfunktionen återställdes till `e9b986e` efter provet.

| Steg | Uppmätt utfall |
|---|---:|
| Listträffar från fyra sökningar i tre kategorier | 76 |
| Känd rättgrupp bland listträffarna | 0 |
| Efter provets listfilter med okända titlar tillåtna | 41 |
| Detaljsvar i det avgränsade urvalet, två per lista | 8 |
| Klarade full validering med respektive utan krav på känd grupp | 0 / 0 |
| Användbara externa recept med standardinställningarna | 0 |
| Externa / interna planeringsförslag i två syntetiska planeringar | 0 / 16 |

Tolv kvotdebiterade anrop, fyra listor och åtta detaljer. Alla gav HTTP 200.
Urvalet var stratifierat per söksida och är ingen uppskattning av hela
leverantörens katalog. Ingen kandidat nådde hushållets slutfilter.
[Stagingprov](https://github.com/pbengtsson74/matvalet-db-backup/actions/runs/50301742809)

Stekfläskets granskade riskmarkering för soja hamnar i samma nyckelmängd
som faktiska ingredienser. Klassificeringen härleder sedan bönor från soja.
SQL sammanför dessutom hushållets uteslutningar, personliga undvikanden och
allergier till en textarray. En ändring i enbart klienten eller adaptern
skulle därför lämna databasen inkonsekvent eller försvaga skyddet för
personer som lagt soja i en uteslutningslista. Ingen sådan ändring gjordes.
En säker senare lösning behöver skilja på verifierade ingredienser,
allergenrisker, preferenser och explicita allergier genom hela flödet,
med konservativ tolkning av befintliga inställningar.

183 tester passerade samt typkontroll och lint. Vecka 53 har fortfarande
sina åtta katalogförslag och noll externa recept. Produktionsmiljön och
PR #7 har lämnats oförändrade.
[Vecka 53](https://github.com/pbengtsson74/matvalet-db-backup/actions/runs/50235704900/attempts/5)

**NO-GO i v2.0.0.** Behåll den interna katalogen och skjut upp
ReceptAPI-aktivering. Avsluta denna optimeringsomgång.
