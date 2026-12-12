# Bengtssons Matval, etapp 1

Det publika repositoryt och länkvägen /matvalet/ används även för Bengtssons Matval. PWA-manifestets id, start_url och scope är samma som tidigare. Webbläsarens nycklar för tema och session återanvänds.

## Exempelbilder

Matbilderna är genererade med OpenAI ImageGen för det här projektet den 11 december 2026. De kommer från en beställd bildkarta med tolv matmotiv. Bilderna har beskärts till separata rutor, skalats till 344 × 344 pixlar och exporterats till WebP. Användning i projektet följer OpenAI:s villkor för genererat innehåll. Bilderna är illustrativa exempel. Receptets egna ingredienser och instruktioner avgör vad rätten innehåller. [OpenAI användarvillkor](https://openai.com/policies/terms-of-use/)

Biblioteket innehåller kyckling, pasta, nötfärs, fläsk, korv, pizza, gryta, gratäng, soppa, vegetarisk rätt, ris och potatis. Tolv filer upptar 306964 byte sammanlagt. Bildmatchningen körs lokalt. Appen laddar receptbilder efter behov och sparar visade bilder i service workerns cache. Den vegetariska exempelbilden är reserv.

Porträttillustrationen är den AI-genererade och godkända PNG som bifogades av beställaren. Ikonerna och de två WebP-versionerna är skalningar av samma illustration. Den maskbara ikonen har en mörkgrön marginal runt motivet så att hela illustrationen ryms i den cirkulära säkerhetszonen. Ikonerna och de optimerade logotyperna är offentligt tillgängliga från GitHub och webbappen efter publicering. Råfilen och underlagsfotografiet finns utanför repositoryt.

## Kort testchecklista

- [ ] Öppna förhandsvisningen på telefon och Chromebook. Testa Hem, Mina val, Handla, Historik och kugghjulet för Inställningar.
- [ ] Kontrollera att dagsval, förloppsindikator, valmarkering och receptkort är läsbara i ljust, mörkt och systemanpassat tema.
- [ ] Öppna ett recept, ändra portioner och byt tillbaka. Kontrollera att den ordinarie handlingslistan fortfarande går att använda.
- [ ] Prova det simulerade familjeflödet och kontrollera fastställd matsedel och samlad historik.
- [ ] Granska porträttet i apphuvud och inloggning samt ikonerna på Android och iOS.

Förhandsvisningen kan köras från utvecklingsgrenens statiska bygge utan Supabase-variabler. Då används syntetiska data och den simulerade familjemedlemmen, så produktionen och familjens faktiska uppgifter förblir separata.
