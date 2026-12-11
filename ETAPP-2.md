# Bengtssons Matval, etapp 2

## Primat och prisunderlag

Den 11 december 2026 svarade API-sidan, villkoren och OpenAPI v3 med HTTP 200. Primat dokumenterar 60 anrop per minut och 2 000 rader per dag på gratisnivån. Nyckeln ska hållas på servern. API:t omfattar svenska kedjor som ICA, Coop, Willys, Hemköp, Lidl och City Gross, med varierande täckning per butik. Store Resolver har stöd för ortnamn. Produktkontraktet innehåller jämförpris, förpackningsmängd, enhet, tillgänglighet och kampanjinformation. Primats ordinarie prisfält kan inkludera offentliga kampanjer, så insamlaren hoppar över rader som API:t markerar som kampanj. Vid nationell sökning returnerar API:t billigaste observerade butik per produkt, vilket kan ge lägre regional relevans.

Gratisnivån kräver länkad källhänvisning där prisdata visas. Villkoren förbjuder återförsäljning och vidaredistribution som en datasamling eller eget API. Appen lagrar därför privata, härledda råvarumedianer och visar endast uppskattad receptkostnad med källhänvisning. Råa katalograder och API-nyckeln lämnar aldrig Edge Function. Ingen autentiserad datainsamling har körts i detta arbete. Lokal butikstäckning och faktisk tillgång till produkter behöver därför verifieras med en giltig gratisnyckel. [API och kvoter](https://primat.nu/api) · [Villkor](https://primat.nu/villkor) · [OpenAPI](https://primat.nu/api/v3/openapi.json)

## Prisberäkningsmodell

- Första behöriga receptgenereringen efter sju dagar reserverar en gemensam prisuppdatering. Högst 45 anrop per försök och högst 12 rader per produktsökning. Inget schemalagt jobb behövs. Utan aktiv användning sker uppdateringen vid nästa generering.
- Sökningen skickar fasta råvarutermer och orten Örnsköldsvik, utan familje- eller personuppgifter. Fullsortimentsbutiker nära orten väljs först. Nationell sökning används när det saknas minst två jämförbara lokala produkter.
- Paketpris omvandlas till SEK per kg, liter eller styck. Jämförpris används när det matchar enheten. Samma EAN räknas en gång. Kampanjer, dubletter och priser utanför 25–400 procent av referensen sorteras bort. Median, enhet, antal jämförbara produkter, geografisk nivå och hämtningstid sparas. Ett avbrott, kvotfel eller saknat pris lämnar föregående användbara råvarupris kvar.
- Exakta enhetsomvandlingar används där de finns. Några vanliga råvaror har dokumenterade schablonvikter per styck eller liter i `pricing.ts`. Det finns grundpriser för 35 råvaror och reservvärden per varugrupp för okända ingredienser. Prisunderlag äldre än åtta dagar märks som äldre.
- Samma motor prissätter AI-recept och reservrecept. Budgetläge prioriterar alternativ omkring 35 kr per portion utan att kasta en annars fungerande veckomeny. Receptets sparade prisunderlag ligger till grund för portionsomräkning och veckokostnad. Redan publicerade recept med äldre prisuppgifter behåller dem. Alla belopp uppskattar förbrukade råvaror och kan avvika från kassapriset.

## Installation efter godkännande

1. Ta backup enligt projektets befintliga Supabase-rutin. Testa först i separat utvecklingsdatabas.
2. Kör `202612110002_planning.sql` och `202612110003_price_book.sql` i ordning. Båda lägger till data eller funktioner och återanvänder befintliga veckor och röster. Tidigare RPC-signaturer kvarstår. Planerings- och prisdata har RLS och ingen direktåtkomst för klientroller.
3. Om familjen vill använda datumaktuella priser, skapa en **gratis** Primat-nyckel enligt leverantörens villkor och spara den som `PRIMAT_API_KEY` i **Supabase → Edge Functions → Secrets**. Utan nyckel används grundprislistan automatiskt.
4. Vid godkänd produktionsrelease, driftsätt Edge Function `generate` med befintliga behörigheter och publicera frontend enligt den ordinarie arbetsgången. Kör kontrollen för två riktiga konton innan någon release taggas.

Vid klientproblem, återställ föregående frontend/Edge Function genom samma publiceringsflöde med verifierade äldre källor. Behåll tabellerna för planeringsuppehåll och priser. Vid behov av full beteendeåterställning kan databasägaren återställa definitionerna av `mat_finalize`, `mat_snapshot`, `mat_command`, `mat_claim` och `mat_publish` från den första migrationen med `CREATE OR REPLACE`. Kör inte om den första migrationen i sin helhet. Ta först backup och kontrollera att ingen aktiv omröstning är beroende av de nya planeringsuppehållen. Gamla klienter får väntestatus för helt pausade veckor och kan inte starta AI för dem.

## Manuellt sluttest

- [ ] Öppna den publika förhandsvisningen och prova ljus/mörk/system samt navigeringen.
- [ ] Gå till Mina val. Rösta, bekräfta, ändra en dag och kontrollera att egen bekräftelse återställs. Bekräfta på nytt och simulera den andra användaren. Kontrollera att veckan låses.
- [ ] Öppna Historik och kontrollera egna val, vinnare och äldre planeringsuppehåll.
- [ ] Pausa en dag och en vecka i Inställningar. Kontrollera att berörda dagar inte visas som röstbara. Återaktivera och kontrollera att schemat återkommer.
- [ ] Simulera uppdaterade priser, gamla priser, reservvärden och ett API-avbrott. Öppna recept och ändra portionsantal.
- [ ] Efter en separat godkänd driftsättning, prova två riktiga konton och verifiera att egna röster syns men partnerns förblir dolda före final.
- [ ] Prova beständig inloggning och utloggning på installerad PWA på fysisk Android, iPhone och Chromebook. Kontrollera återöppning, förnyad session och utgången/återkallad session.
- [ ] Kontrollera drift med en verifierad Primat Free-nyckel samt lokal täckning i Örnsköldsvik.

Förhandsvisningen har syntetiska konton, röster och priser samt eget PWA-id, cache, service worker och lokal lagring. Den anropar varken produktionsdatabas eller API-leverantörer.
