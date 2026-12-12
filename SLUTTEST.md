# Manuellt sluttest för Bengtssons Matval – v1.0.0

Bocka av först när du själv har kontrollerat resultatet. Prova navigering och familjeflöde på Android, iPhone och Chromebook.

Börja i den [isolerade förhandsvisningen](https://pbengtsson74.github.io/matvalet/preview/) med syntetiska data. Använd **Inställningar → Testdata → Återställ förhandsvisningen** för att börja om. Använd två fysiska telefoner och två befintliga konton för kontroll av inloggning, synkronisering, riktig AI och prisdata först i en separat godkänd miljö för v1.0.0.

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


## Design, navigering och PWA

- [ ] Kontrollera namn, appikon, navigering och läsbara receptkort på mobil och Chromebook. Växla mellan ljust, mörkt och systemtema. Ladda om och kontrollera att temat sparats.
- [ ] Installera även förhandsvisningen. Kontrollera att den öppnar under `/matvalet/preview/` med eget app-id och att återställning av testdata bara påverkar den förhandsvisningen.
- [ ] Öppna den installerade appen igen. Kontrollera beständig inloggning med riktiga konton i den godkända miljön och att en återkallad session leder tillbaka till inloggningen.

## Veckor, planeringsuppehåll och historik

- [ ] Välj en rätt och kontrollera att den visas direkt i **Mina val** och finns kvar efter omladdning. Bekräfta och använd **Ändra val** innan den andra personen har bekräftat. Kontrollera att du behöver bekräfta på nytt.
- [ ] Pausa en enskild dag i nästa vecka och kontrollera att **Överhoppad** visas, att dagen räknas bort från röstningsförloppet och att pausen finns kvar efter omladdning.
- [ ] Fastställ aktuell vecka. Försök pausa den och kontrollera att låsningen förklaras. Pausa hela nästa vecka och kontrollera pausläget, 0 kr i planerad kostnad och att inga inköp planeras.
- [ ] Pausa flera veckor över ett årsskifte och kontrollera veckonummer och datum. Återaktivera och kontrollera att planerade dagar återkommer. Kontrollera även att ändringen syns för båda kontona i den godkända tvåkontomiljön.
- [ ] Öppna **Historik** och kontrollera tidigare matsedlar och sparade röstningsresultat.

## Fastställda val och kostnad

- [ ] Kontrollera ett kort där ditt val vann och ett där familjemedlemmens val vann. Kontrollera veckodag, exempelbild, aktuell rätt, portioner, uppskattat portionspris och den enda åtgärden **Visa recept**.
- [ ] Öppna **Röstningsdetaljer** och kontrollera att sektionen är infälld före öppning. Kontrollera ursprunglig röst, ursprunglig vinnare, om ditt val vann och vem som hade utslagsrösten när den användes.
- [ ] Välj **Byt rätt** i matsedeln. Kontrollera **Ändrad efter omröstning**, aktuell rätt och recept i Mina val, omräknad veckokostnad samt uppdaterad handlingslista. Kontrollera efter omladdning att den historiska rösten finns kvar.
- [ ] Jämför portionspris och veckokostnad. Kontrollera märkning och källa för aktuellt, äldre och reservprisunderlag. Verifiera verklig Primat-täckning för Örnsköldsvik i godkänd miljö med en gratisnyckel. Kontrollera att användbar kostnad visas även när prisuppdateringen uteblir.

## Handlingslista och butiksexport

- [ ] Prova att lägga till, ändra och ta bort en egen vara. Tryck på husikonen **Hemma** för en annan vara. Kontrollera skillnaden mellan köpt, finns hemma och behöver köpas på en liten skärm. Kontrollera att markeringen syns på den andra telefonen och att ett andra tryck återställer varan. Prova **Dölj klara varor** och den vanliga kopieringen av handlingslistan.
- [ ] Öppna **Handla → Handla hos Willys eller Coop** när veckan är fastställd. Bocka av en vara och markera en annan som hemma. Båda ska saknas i standardexporten och visas när **Bara varor som återstår att köpa** avmarkeras.
- [ ] Kopiera butikslistan och klistra in den i ett tomt textfält. Kontrollera svenska produktnamn, en vara per rad, summerade kompatibla enheter och att pausade dagar samt utbytta recept inte bidrar med gamla mängder.
- [ ] Välj **Kopiera produktnamn** och **Öppna Willys Listsök**. Klistra in texten och kontrollera att den har ett unikt produktnamn per rad och att Willys tolkar raderna. Kontrollera också länken till Willys startsida. Välj **Öppna Coop** och sök manuellt efter en vara med hjälp av listan med mängder.
- [ ] Återgå till Handla och ladda om. Kontrollera att namn, mängder, avbockningar, hemmamarkeringar och egna varor finns kvar efter exporten.

## Verklig Primat-data i separat Supabase Free-projekt

Använd ett nytt testprojekt och syntetiska konton. Läs [Primat-verifieringen](PRIMAT-VERIFIERING.md) för projektinställningar, kvot och kända begränsningar. Den publika förhandsvisningen använder simulerade priser.

- [ ] Kontrollera att nyckeln ger ett autentiserat svar och att butikssökningen, produktlistan och förpackningsfälten följer API-kontraktet. Registrera vilka butiker i Örnsköldsvik som faktiskt bidrar med godkända produkter.
- [ ] Jämför verkliga enhetspriser med reservpriser för nötfärs, blandfärs, kycklingfilé, fläskfilé, falukorv, potatis, ris, pasta, gul lök, morot, vispgrädde, crème fraîche, mjölk, ost, ägg och krossade tomater. Notera varor utan användbart pris samt produktens bekräftelsedatum.
- [ ] Generera en testvecka. Räkna själv mängd gånger enhetspris och jämför med portionspris och veckosumma. Jämför förbrukningskostnaden separat med kostnaden för hela förpackningar.
- [ ] Kontrollera att en godkänd generering startar uppdateringen när minst sju dagar gått. Generera samtidigt med två testkonton och verifiera en prisreservation och högst 45 anrop. Kontrollera även att upprepade genereringar under spärrtiden ger noll Primat-anrop.
- [ ] Simulera 401, 429 och nätverksavbrott. Verifiera att matplaneringen fortsätter med senast fungerande prisunderlag eller reservpriser. Kontrollera nationell reservväg när lokal data saknas samt filtrering av extremvärden, dubbletter och ogiltiga förpackningar.
- [ ] Kontrollera länken till Primat, datum för prisunderlaget och eventuell reservmärkning på recept och matsedel. Jämför appens hämtningstid med produktens bekräftelsedatum.

## MAT-018 · Veckoplanering och notiser

- [ ] Öppna **Inställningar → Notiser och planering**. Kontrollera måndag 18.00, tisdag 19.00, onsdag 18.00 och torsdag 15.00. Ändra en tid, stäng av en påminnelse, ladda om och återställ standard.
- [ ] Prova samtliga fem simulerade notiser i förhandsvisningen. Bekräfta en gång och kontrollera att den simulerade röstningspåminnelsen bara gäller den andra familjemedlemmen. Bekräfta båda och kontrollera färdigmeddelandet.
- [ ] Markera varor som köpta eller hemma. Verifiera antalet kvarvarande varor i handlingspåminnelsen och att inget utskick blir aktuellt när samtliga är klara. Kontrollera även torsdagens röstningspåminnelse när menyn fortfarande väntar på röster.
- [ ] Prova helt respektive delvis pausad vecka. Kontrollera att förslag aldrig skapas för helt pausad vecka och att ingen får en röstningspåminnelse för den.
- [ ] I en separat godkänd miljö, aktivera [verkliga pushnotiser och Cron](MAT-018.md). Prova två konton och testa push även när appen är stängd. Klicka och kontrollera rätt vecka och vy.
- [ ] Lägg en genereringstid nära nu. Kontrollera att förslag kommer utan att appen är öppen. Kontrollera att redan sparade förslag och röster finns kvar när Cron kör igen. Prova årsskifte, sommartid och en sen körning i den isolerade miljön.
- [ ] Prova AI-avbrott och kontrollera reservrecept, kvot och strikta ingrediensbegränsningar. Om både AI och reservrecept misslyckas ska inga förslag annonseras som klara. Kontrollera manuell planering med push avstängd.
