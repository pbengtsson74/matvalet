# Bengtssons Matval, etapp 1

Det publika repositoryt och länkvägen /matvalet/ används även för Bengtssons Matval. PWA-manifestets id, start_url och scope är samma som tidigare. Webbläsarens nycklar för tema och session återanvänds.

## Exempelbilder

Matbilderna är genererade med OpenAI ImageGen för det här projektet den 11 december 2026. De kommer från en beställd bildkarta med tolv matmotiv. Bilderna har beskärts till separata rutor, skalats till 344 × 344 pixlar och exporterats till WebP. Användning i projektet följer OpenAI:s villkor för genererat innehåll. Bilderna är illustrativa exempel. Receptets egna ingredienser och instruktioner avgör vad rätten innehåller. [OpenAI användarvillkor](https://openai.com/policies/terms-of-use/)

Biblioteket innehåller kyckling, pasta, nötfärs, fläsk, korv, pizza, gryta, gratäng, soppa, vegetarisk rätt, ris och potatis. Tolv filer upptar 306964 byte sammanlagt. Bildmatchningen körs lokalt. Appen laddar receptbilder efter behov och sparar visade bilder i service workerns cache. En neutral tallriksillustration är reserv.

Porträttillustrationen är den AI-genererade och godkända PNG som bifogades av beställaren. Ikonerna och de två WebP-versionerna är skalningar av samma illustration. Den maskbara ikonen har en mörkgrön marginal runt motivet så att hela illustrationen ryms i den cirkulära säkerhetszonen. Ikonerna och de optimerade logotyperna är offentligt tillgängliga från GitHub och webbappen efter publicering. Råfilen och underlagsfotografiet finns utanför repositoryt.

## Kort testchecklista

- [ ] Öppna förhandsvisningen på telefon och Chromebook. Testa Hem, Mina val, Handla, Historik och kugghjulet för Inställningar.
- [ ] Kontrollera att dagsval, förloppsindikator, valmarkering och receptkort är läsbara i ljust, mörkt och systemanpassat tema.
- [ ] Öppna ett recept, ändra portioner och byt tillbaka. Kontrollera att den ordinarie handlingslistan fortfarande går att använda.
- [ ] Prova det simulerade familjeflödet och kontrollera fastställd matsedel och samlad historik.
- [ ] Granska porträttet i apphuvud och inloggning samt ikonerna på Android och iOS.

Förhandsvisningen kan köras från utvecklingsgrenens statiska bygge utan Supabase-variabler. Då används syntetiska data och den simulerade familjemedlemmen, så produktionen och familjens faktiska uppgifter förblir separata.

## Matvalet v1.1.0

### MAT-030 är slutgodkänd

Användaren slutgodkände commit `2bb276439e75344e799fce72624fc4be3bc0fef0`. Mobiltestet gav 4 av 4 godkända och Chromebook-testet 3 av 3, utan anmärkningar. Den fyllda handlingslistan accepterades utifrån de automatiska testerna. MAT-028–029 bygger vidare på den layouten.

### MAT-028 och MAT-029

Användaren slutgodkände MAT-028 och MAT-029 i commit `ac4db93fea934e211e0a07dfd5638786b52108be`. Samtliga sex manuella testpunkter godkändes utan anmärkningar. MAT-028–030 är slutgodkända och utgör designbasen för fortsatt utveckling. [Förstudie för receptmotorn](MAT-020-024-FORSTUDIE.md)

Matvalet är appens namn. Planera, laga och handla tillsammans är underrubriken. Hushållets namn hämtas separat från befintlig familjepost. Förhandsvisningen använder Bengtssons som syntetiskt exempel. Inför publicering krävs ingen omdöpning av familjer, ändring i autentiseringen eller databasändring.

Bestick och växt finns som en skalfri lokal SVG. Appen färgsätter den med Salvia & skiffers respektive temafärger. PWA har ikoner på 192 och 512 px, en maskable-variant på 512 px, en Apple Touch-ikon på 180 px samt favicon i 16, 32 och 48 px.

### Uppgradera befintliga PWA-installationer

1. Vid kommande godkänd produktionspublicering levereras ändringen på befintlig adress `https://pbengtsson74.github.io/matvalet/`. Kontrollera att manifestets relativa `id`, `start_url` och `scope` fortfarande är `./` och att service workern har samma adress och scope. Förhandsvisningen behåller sitt separata id och sin lokala lagring.
2. Öppna den befintliga installationen med internetanslutning så att webbläsaren kan hämta uppdateringen. Stäng sedan alla Matvalet-fönster och flikar och öppna via samma ikon. Det ger den väntande service workern möjlighet att ta över. Webbläsarens eventuella dialog för ändrat namn eller ikon kan godkännas när den visas.
3. Kontrollera samma konto, hushåll och historik efter uppdateringen. Autentisering, lagringsnycklar och användardata använder samma origin och backend. Rensa ingen webbdata som en del av uppgraderingen.
4. Verifiera ikonen på befintliga installationer på Chromebook, Android och iOS. Operativsystemet kan behålla det gamla namnet och ikonen ett tag, särskilt för en sparad iOS-genväg. Låt den befintliga installationen ligga kvar under kontrollen och prova först att öppna den på nytt. En eventuell ny genväg hanteras separat efter kontroll av hur just den enheten lagrar PWA-sessionen.
