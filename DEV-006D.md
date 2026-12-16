# DEV-006D · Uppföljning

Utgångspunkt `f9a290599181f78cbb99c22009b6c602adadac93` på `develop/v2.0.0`, draft-PR #7. Manuell utgångsstatus är 20 av 23 godkända Chromebook-kontroller.

## MAT-017 · Bildtäckning

Urval | Exakt | Kompatibelt närbesläktat | Kategori | Neutral
--- | ---: | ---: | ---: | ---:
Aktiv intern katalog, en rad per rättgrupp (200) | 75 (37,5 %) | 0 (0 %) | 3 (1,5 %) | 122 (61,0 %)
Standardfilter, före datum och historik (122) | 34 (27,9 %) | 0 (0 %) | 2 (1,6 %) | 86 (70,5 %)
Färskt prov av previewhushåll 1, tre veckor (24 förslagsrader) | 5 (20,8 %) | 0 (0 %) | 0 (0 %) | 19 (79,2 %)

Previewprovet bygger på tom lokal lagring och en deterministisk slumpsekvens med startvärde 71. Det omfattar aktuell vecka, föregående vecka och nästa vecka. Utfallet hos en viss användare varierar med sparat läge, inställningar och planeringstidpunkt. Standardfiltret är katalogens `eligibleRecipes` med `defaults`.

Zucchiniplättar med dillpotatis, Kycklingfrikassé med purjo och ärtor och Tomatgryta med kyckling och röda linser saknar godkänd exakt bild och ett godkänt kompatibelt motiv. Kycklingkategorins valbara generella motiv gäller annan tillagning, till exempel rostad kyckling eller rispanna. Zucchiniplättarna motsvarar varken de registrerade motiven för rostad potatis eller rostade grönsaker. För de 122 grupperna med neutral bild behövs motiv som motsvarar den faktiska rätten om målet är fotografisk täckning för hela katalogen. Prioritera frekvent valda vardagsrätter i en eventuell senare bildetapp. De 80 bildfilerna, 75 godkända kopplingarna och bildreglerna är oförändrade.

## MAT-018 · Enstaka förslag

Färsk preview skapar två förslag per aktiv dag. Ett sparat veckoläge kan ge ett enda förslag av två verifierade anledningar. Tidigare kompletteringslogik räknade en dag som ifylld så snart ett förslag fanns. Dessutom kan hushållets aktuella allergier, uteslutningar eller närliggande matsedlar spärra ett av två redan sparade förslag.

Preview erbjuder nu **Komplettera matförslag** vid en faktiskt tom sparad plats som kan fyllas med ett tillåtet recept. Kompletteringen använder katalogens vanliga begränsningar, behåller redan sparade förslag och undviker deras rättgrupper. Vid verklig receptbrist används befintligt bristmeddelande. Om en regel har spärrat ett redan sparat förslag förklarar vyn varför antalet minskat. Spärrade förslag ersätts inte i en redan komplett planering. Röster på spärrade alternativ räknas heller inte som giltiga när användaren ska bekräfta eller fastställa. Produktionens serverflöde och reglerna för planeringsuppehåll är oförändrade. Det exakta lokala tillståndet i det ursprungliga manuella provet fanns inte tillgängligt.

## MAT-019 · Upplevda upprepningar

Chromium verifierade fyra aktiva dagar med åtta olika receptnamn i ett färskt hushåll. Katalogtesterna kontrollerar unika rättgrupper. Ett separat previewprov visar hur olika recept kan få samma neutrala bild och ändå visas på rätt dag vid växling. Ingen felaktig dagsväxling eller upprepning av rättgrupp återskapades. Bildreglerna kräver ingen ändring.

## MAT-020 · ReceptAPI

Det syntetiska testet väljer ett godkänt ReceptAPI-recept före ett internt komplement även när katalogen innehåller den externa rättens grupp. Samma grupp väljs bara en gång. Recept som strider mot allergier, historik eller tillagningstid väljs bort. Befintligt tillägg på 20 poäng ger extern prioritet inom de alternativ som klarar reglerna. Vid frekvenskonflikt eller otillräckligt externt urval kan katalogrecept ta platser. Ingen bildpoäng eller automatisk AI-generering ingår i urvalet. Ingen algoritmändring eller aktivering behövs för detta ärende. Andelen användbara träffar från en riktig API-nyckel återstår att mäta. [Planeringsbeslut](DEV-002.md)

## Kvar till DEV-007

- Verifiera aktuella Free-villkor, särskilt retention, borttagning och hantering av offlinekopior, exporter och krypterad backup. Behåll 100 anrop per nyckel och UTC-dygn, fördelat på 90 för planering och 10 för underhåll. Separata lokala räknare får inte användas för att överskrida taket.
- Prova riktiga Free-svar, normalisering och träffgrad i isolerad staging. Planera minst fyra veckomenyer med totalt 32 platser. Rapportera andel externa recept, katalogkomplettering och beteendet för nästa och nästnästa vecka. Kontrollera attribution, originalkälla och allergeninformation.
- Verifiera spärren före aktivering, Cron, en fullständigt hämtad borttagningslista och återhämtning efter timeout och HTTP 429. Behåll retention på 21 dagar som standard inom tillåtna 1–30 dagar och cache av som standard med konfigurerbart tak på 72 timmar. En lyckad borttagningskontroll inom sex dagar krävs för extern planering.
- Verifiera rensning genom hela kedjan. Kontrollera recept, ingredienser, automatiska inköpsrader, historik, cache, exporter och backup. Provåterställ i isolerad miljö. Gallra eller uteslut externa kopior enligt villkoren, även vid återställning, nyckelupphörande och raderingsbegäran. En återställning ska vara rensad innan åtkomst öppnas.
- Slutför stagingverifiering av migration 014–018, RLS, samtidighet, push, backup och återställning. Inhämta separat godkännande innan aktivering. [Tidigare beslut för DEV-007](DEV-002.md#kontroll-före-verklig-aktivering-i-dev-007)
