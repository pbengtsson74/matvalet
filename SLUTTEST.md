# Manuellt sluttest för Bengtssons Matval – v1.0.0, etapp 1

Kör efter godkänd driftsättning på två fysiska telefoner med de två befintliga kontona. Använd [publiceringsadressen](https://pbengtsson74.github.io/matvalet/). Bocka av först när du själv har kontrollerat resultatet.

## Installation och familj

- [ ] Öppna appen på båda telefonerna. Installera som PWA via Chrome-menyn på Android eller **Dela → Lägg till på hemskärmen** i Safari på iOS. Starta från appikonen.
- [ ] Logga in med olika befintliga konton. Inloggningssidan erbjuder ingen självregistrering.
- [ ] Skapa familjen på telefon A. Skapa en engångsinbjudan och öppna länken på telefon B. Kontrollera att båda ser samma familj.
- [ ] Öppna appen utloggad i ett privat webbläsarfönster. Kontrollera att familj, röster och inköp inte går att se, även med en direktlänk till matsedeln eller handlingslistan. Den redan använda inbjudningslänken ska inte gå att använda för att gå med igen.

## Förslag, reservrecept och röstning

- [ ] Spara en tydlig matpreferens. Kontrollera att en verklig generering via Workers AI slutförs och att förslagen visas utan märkningen **Reservrecept**. Om förslag redan skapats, välj **Inställningar → Skapa nya förslag** innan någon röstar.
- [ ] Kontrollera att måndag till torsdag har tre förslag var med standardinställningarna. Två ska visas om familjen valt två. Kontrollera att preferensen respekteras och att fisk, skaldjur och bönor undviks.
- [ ] Testa oberoendet från AI innan någon röstar. Avmarkera **Använd AI för matförslag när tjänsten är konfigurerad**, spara och välj **Skapa nya förslag**. Kontrollera att **Reservrecept** visas och att räknaren för AI-försök inte ökar. Återställ inställningen. Nästa generering kan åter använda AI.
- [ ] Rösta från båda telefonerna. Bekräfta först på A och kontrollera att B inte kan se A:s enskilda röster.
- [ ] Rösta olika på minst tre dagar och bekräfta på båda telefonerna. Kontrollera att utslagsrösten växlar och att båda får samma färdiga matsedel.

## Recept, inköp och säkerhet

- [ ] Kontrollera ingredienser och tillagningssteg. Standardrecept ska visa fyra portioner. Ändra portioner tillfälligt och kontrollera att receptmängderna räknas om utan att handlingslistan ändras.
- [ ] Jämför handlingslistan på båda telefonerna med recepten. Bocka av en vara på A och kontrollera att avbockningen syns på B.
- [ ] Lägg till en egen vara och byt en planerad rätt. Kontrollera att den egna varan finns kvar.
- [ ] Logga ut och logga in igen med båda kontona. Kontrollera att familjen och veckans data kommer tillbaka för rätt användare.
- [ ] Kontrollera sidans källkod eller nätverksflik i Chrome på Chromebook. Där får Supabase-adressen och den publicerbara nyckeln synas. Cloudflare-token, Supabase Access Token och servernyckel får aldrig synas i webbläsaren.
- [ ] Kontrollera att Supabase, Cloudflare Workers AI och GitHub fortfarande används inom gratisnivåernas gränser.

De automatiserade testerna verifierar avvisade AI-svar med mockad tjänst och testar reservrecepten separat. Reservtestet ovan använder samma reservrecept i den driftsatta appen utan att ändra några tjänstehemligheter.
