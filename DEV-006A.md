# DEV-006A · Bildmatchning och bildregister

De tolv befintliga WebP-bilderna finns kvar i `public/food/`. Förhandsvisningen använde tidigare ord som ”pasta” eller ”gratäng” före kontroller av råvara, vilket kunde para ihop ett vegetariskt recept med en bild vars topping eller fyllning var osäker. Bildvalet går nu genom `src/food-registry.ts` och `src/food.ts`. Det påverkar varken recepturval, allergispärrar eller handlingslistan.

## Register och prioritering

1. **Exakt maträttsgrupp.** Utgångspunkten är receptets interna `dishGroup`. När den saknas prövas planerarens gruppuppslag och därefter normaliserade, granskade alias. Sökningen hanterar skillnader i accenter, bindestreck, mellanslag och enkla kockprefix. En uttryckligt angiven grupp skrivs inte över av namnet.
2. **Närbesläktad rätt.** Varje grupp som får låna ett motiv listas uttryckligen i bildpostens `related`. Exempelvis kan den gräddiga korvpannan med ris använda samma exempelbild som korvstroganoff. Paprikakorv med potatismos faller utanför regeln. Vid flera kompatibla kandidater väljs den första i registret.
3. **Kategori.** Varje kategoriillustration kräver en viss matkategori, granskade ledtrådar i titeln och angivna ingredienser. Pasta, pizza och gratäng behålls i biblioteket men saknar aktiv matchning eftersom bildens topping eller fyllning är osäker.
4. **Neutral illustration.** Okända, motsägande eller ofullständiga uppgifter ger en neutral tallrik. Alla tre matbildsnivåerna kräver rätt kategori och matchande ingredienser. Motstridiga signaler om kött eller fisk ger neutral reserv. Bildvalet är vägledning om motivet. Ingredienslistan och produktmärkningen avgör vilken mat ett recept innehåller.

`FoodPhoto` används i Veckan, Matsedeln, receptdialogen och katalogpiloten. Katalogens beslut att utelämna en bild respekteras. GitHub Pages använder relativa sökvägar. En bild som inte kan avkodas ersätts en gång av den neutrala illustrationen som ingår i bygget. Service workern förladdar bara neutralbilden bland matbilderna och sparar övriga bildfiler när de faktiskt efterfrågas. Vid en cachemiss offline kan den leverera neutralbilden direkt. Bygget räknar in varje registrerad fils innehåll i cacheversionen. Appen hämtar varken bilddata från ReceptAPI eller genererar bilder vid användning.

## Lägg till motiv i DEV-006B

1. Exportera WebP i **800 × 600 px (4:3)**, normalt **60–100 kB eller mindre**. Använd stabila ASCII-filnamn efter rättgrupp, exempelvis `korvstroganoff.webp`, i `public/food/`. Planera för 80 maträttsspecifika motiv.
2. Lägg till posten i `dishImages` med befintligt `group`, filnamn, alternativa namn och `match`. Ange obligatorisk kategori och synliga råvaror eller tillbehör. Använd även titelregel när den behövs för att skilja tillagningssätt. Lägg bara till en `related`-grupp efter kontroll av huvudingrediens, tillagningssätt och synliga tillbehör.
3. Granska motiv, filstorlek, dimensioner och användningsrätt. Förhandsgranska beskärningen i appens befintliga kort och receptdialog. Kör `npm test -- tests/food.test.ts` och `npm run e2e -- tests/food-images.spec.ts`. Filtestet kontrollerar registrerade filreferenser, grupper och alias. Kontrollera även att avsiktligt felaktig kategori eller ersatt huvudingrediens ger neutral bild.

## Verifiering

Kontrollerna nedan operationaliserar T01–T08 och de relevanta tekniska delarna av T16–T25 utifrån etappens kravtext.

| Område | Kontroller |
|---|---|
| T01–T04 | Fyra prioritetsnivåer, intern grupp, alternativa namn, stavning och kockprefix. |
| T05–T08 | Vegetariska och motstridiga kategorier, oförenliga tillbehör, okänd grupp samt ReceptAPI och intern reserv. |
| T16–T19 | Samma bild i röstning, matsedel och receptdialog. Gemensam bildkomponent och relativa sökvägar. |
| T20–T23 | HTTP 404, trasiga bilddata, neutral reserv och offlinecache utan förladdning av hela biblioteket. |
| T24–T25 | Inga externa bildanrop, validering av registerfiler och ordinarie regressioner. |

Fem nya enhetstester och fyra riktade Chromium-tester täcker registret och bildvalet. De externa receptuppgifterna i testerna är syntetiska. Befintliga bilder är 344 × 344 px och används i sina nuvarande visuella proportioner. DEV-006B ansvarar för granskning av nya 4:3-motiv.

Lokal verifiering godkände bygg och TypeScript-kontroll, sex Vitest-tester för bildregister och befintlig PWA-identitet samt sex Chromium-tester för bildflöden och katalogpiloten. Ordinarie regressionssvit körs för utvecklingsgrenen. [CI-status för draft-PR #7](https://github.com/pbengtsson74/matvalet/pull/7/checks)
