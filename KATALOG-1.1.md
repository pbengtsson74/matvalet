# Receptkatalog för Matvalet v1.1.0

## Godkännanden inför etappen

Projektägaren har manuellt godkänt MAT-020–030 i den isolerade förhandsvisningen. BUG-002 är slutgodkänd med 4/4 och MAT-025–027 med 8/8. Inga anmärkningar återstår från de manuella testerna. Katalogutökningen inväntar ett eget manuellt godkännande.

## Urval, källor och granskning

Katalogen innehåller 120 unika rättgrupper. Av dessa är 93 nyskrivna originalrecept för Matvalet med separat källpost. Äldre recept behåller ursprunglig källpost, versionshistorik och rättgrupp. Wikibooks-receptet behåller den verifierade revisionen och CC BY-SA 4.0-attribueringen. Veckoplaneringen väljer ur den lokala katalogen med befintliga filter, historik och favoritregler. Urvalet gör inga AI- eller API-anrop i förhandsvisningen.

| Kategori | Unika rättgrupper |
| --- | ---: |
| Vegetariskt | 51 |
| Kyckling | 22 |
| Nöt | 17 |
| Fläsk | 16 |
| Fisk | 11 |
| Skaldjur | 3 |

- Prisintervall 9,11–40,38 kr per portion vid fyra portioner. Det gäller uppskattad förbrukad mängd och den interna prisboken.
- Uppskattade tider 20–60 minuter. Veckoplaneringen använder hushållets maxtid. Katalogvyn visar hela urvalet.
- Samtliga 125 råvarunamn har allergengranskning. Kontrollerna skiljer mellan deklarerade allergener och ämnen som måste kontrolleras på produktmärkningen. Katalogen anger träffar för bland annat gluten, ägg, mjölk, selleri, sesam, senap, soja, jordnötter, fisk, kräftdjur och möjliga sulfiter. Frånvaro av en ingrediens i receptet säger inget om spår i en viss vara.
- Varje nytt recept har uttryckliga grundmängder för fyra portioner, steg, tillagningstid, kategori och separat rättgrupp. Mängder, ingredienstäckning, pris och skalning ingår i de automatiska kontrollerna. Rättgrupperna har granskats redaktionellt utifrån huvudråvara, rättens form och metod, inklusive jämförelse med befintlig katalog. Automatiken kontrollerar identiska namn och rättgrupps-ID.
- Exempelbilder representerar tillagningssätt eller kategori. Nya fisk- och skaldjursrecept visas utan bild eftersom rätt typ av lokal exempelbild saknas. Inga bilder har kopierats från receptkällor.
- **Redaktionell granskning genomförd. Praktisk provlagning har inte genomförts.** Angivna tider och mängder ska därför bedömas som redaktionella uppskattningar innan bred användning.

## Simulerad veckoplanering

Tio separata syntetiska hushåll med varsin historik och två hushållsmedlemmar testades över 52 kalenderveckor vardera. Varje lyckad vecka innehåller fyra dagar med tre olika förslag per dag. Ett förslag per dag fastställs och spärras i alla senare veckor. Ett förslag som aldrig fastställts kan erbjudas igen. Tabellen visar därför sammanhängande veckor utan upprepade **fastställda middagar** med framåtriktad planering. Ingen favorit aktiverades i mätningen. Ett separat test visar att en uttrycklig favorit kan tillåtas trots historiken, medan samma funktion aldrig tillåter en allergiträff.

| Profil | Tillåtna grupper före historik | Veckor utan upprepade middagar |
| --- | ---: | ---: |
| Standard, utan fisk, skaldjur och bönor | 82 | 18 |
| Standard + mjölkfritt | 32 | 6 |
| Standard + glutenfritt | 41 | 8 |
| Standard + max 30 min | 42 | 8 |
| Standard + max 18 kr/portion | 30 | 5 |
| Standard + mjölk- och glutenfritt | 23 | 3 |
| Standard + mjölk- och glutenfritt, 30 min och 18 kr | 7 | 0 |
| Alla råvaror, max 40 min | 113 | 26 |
| Vegetariskt, max 25 kr/portion | 39 | 7 |
| Max 1 kr/portion | 0 | 0 |

Hushållen med färre än tolv möjliga rättgrupper får ett bristbesked redan första veckan. Varje senare planeringsförsök verifierar fortsatt att historik och hårda filter består. Vid kombinerade filter kan den faktiska kapaciteten variera med vilka allergener och produktvillkor hushållet anger.

## Manuell checklista

- [ ] Öppna [katalogen i förhandsvisningen](https://pbengtsson74.github.io/matvalet/preview/catalog.html?expanded=1). Kontrollera antal och sök exempelvis efter Jordnötskyckling, Rödbetsbiffar eller Tomatbakad torsk.
- [ ] Öppna minst ett nytt recept från varje kategori. Kontrollera mängder, steg, tid, källpost, allergener och bilduppgift.
- [ ] Byt portionsantal i ett nytt recept och jämför mängder och pris i handlingslistan. Granska också originalkällan för Wikibooks-receptet.
- [ ] Planera ett par nya veckor med standardinställningar. Kontrollera att veckans förslag är unika och att en fastställd middag spärras för senare veckor.
- [ ] Ange mjölk och gluten som allergier. Kontrollera att förslag följer villkoren, att en favorit inte kan kringgå en allergi och att otillräckligt urval får ett bristbesked.
- [ ] Växla hushåll och kontrollera att inställningar, favoriter och historik är separata.

## Regressioner

Hela den automatiserade sviten körs. Den omfattar röstning, historik, bild och design, kontosessioner, inköpsexport, paus, prislogik, schema och omplanering (MAT-001–019 och BUG-001), katalog, urval och favoriter (MAT-020–024), hushållsroller och inbjudningar (MAT-025–027 och BUG-002) samt namn, appikoner och layout (MAT-028–030). Supabase, Primat, Cron och push kontrolleras på isolerade eller simulerade testvägar. Extern butiksinloggning och fysisk PWA-installation ingår i tidigare manuella kontroller, och körs separat från den automatiska sviten.
