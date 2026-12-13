# MAT-032B – Hushållshantering och testverktyg

Projektägaren godkände MAT-032 på `ffcff58d38d60b263085ee410aee82b8fe206669` med 5 av 5 manuella testpunkter.

## Säkerhet och kapacitet

- Systemöversikten visar hushållsnamn, medlemsnamn, roller, status och antal. Systemrollen ger inga nya läsrättigheter till hushållens privata innehåll.
- Inaktivering stoppar åtkomst och nya schemalagda jobb, spärrar pågående genereringsanspråk och återkallar väntande inbjudningar. Redan skickade pushmeddelanden kan inte återkallas. Återaktivering bevarar historiken och kräver ledig kapacitet.
- Samma databaslås samordnar hushållsinlösen, inaktivering och återaktivering. Gränserna är 10 aktiva hushåll, två aktiva medlemmar per hushåll och 20 aktiva medlemmar totalt. Gränsen på 15 lagrade hushåll omfattar även inaktiva hushåll. Vid full lagringskapacitet måste ett inaktivt hushåll raderas innan ytterligare ett hushåll kan skapas.
- Permanent radering kräver att hushållet är inaktivt och att dess exakta namn anges. Det egna hushållet skyddas. Databasen raderar hushållets kopplade uppgifter i en transaktion. Auth-konton bevaras. För äldre redan använda systeminbjudningar kan säker koppling till ett skapat hushåll saknas. Sådana rader kan ligga kvar som utgången engångsmetadata.
- Medlemsborttagning återanvänder hushållsadministrationens logik. Åtkomsten återkallas, oavslutade röster tas bort och fastställda matsedlar och historik bevaras. Hushållets administratör kan inte tas bort den vägen.
- Den interna loggen behåller högst 1 000 administrativa händelser och innehåller tidpunkt, utförar-ID, åtgärdstyp och berört ID.

Kandidatmigrationen finns i `supabase/staged/202612110011_household_lifecycle.sql`. Prova den efter 008–010 i en separat testdatabas med syntetiska konton innan någon produktionsändring planeras. Inaktivering går att återställa via systemöversikten. Efter permanent radering krävs en tidigare verifierad databasbackup för återställning. Återställ i en isolerad databas och kontrollera vilka uppgifter som tillhör hushållet innan data förs tillbaka.

## Manuellt omtest i isolerad förhandsvisning

- [ ] Expandera ett aktivt testhushåll. Kontrollera namn, roller och medlemsstatus.
- [ ] Avbryt inaktivering och kontrollera att åtkomsten finns kvar. Bekräfta sedan inaktivering. Kontrollera att översikten flyttar hushållet, att kapaciteten frigörs och att medlemmen tappar åtkomst i en annan flik.
- [ ] Återaktivera hushållet. Kontrollera att historiken finns kvar och att återkallad länk fortfarande nekas.
- [ ] Ta bort en vanlig medlem. Kontrollera att medlemsplatsen frigörs och att en ny medlem kan bjudas in. Kontrollera att fastställd matsedel finns kvar.
- [ ] Inaktivera och radera ett syntetiskt hushåll. Kontrollera att fel hushållsnamn blockerar radering och att rätt namn raderar endast det valda hushållet.
- [ ] Öppna Inställningar → Testverktyg på mobil och Chromebook, i ljust och mörkt tema. Båda knapparna ska ha ikon, ligga vertikalt och gå att använda var för sig. Kontrollera att katalogen öppnas och att hushållsbytet fungerar.
