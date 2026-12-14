# Matvalet

Planera, laga och handla tillsammans. Se [designbeslut och uppgradering av installerade appar](DESIGN.md#matvalet-v110).

Matvalet låter familjen rösta på veckans middagar. Appen skapar en gemensam matsedel och summerar ingredienserna i en handlingslista. Gränssnittet är på svenska, priserna anges i SEK och veckor räknas enligt ISO i tidszonen Europe/Stockholm.

[Etapp 2: prisunderlag, migration och sluttest](ETAPP-2.md)
[Design, bildkällor och manuell testchecklista](DESIGN.md)
[Installera från en Chromebook](SETUP.md) · [Arkitektur och databas](ARCHITECTURE.md) · [Manuellt sluttest](SLUTTEST.md)

## Använd appen

1. **Rösta**. Välj en maträtt per dag. Du kan öppna receptet och ändra dina val tills du bekräftar. När familjen har bekräftat öppnas matsedeln automatiskt. Utslagsrösten växlar vid varje faktiskt oavgjort resultat och turen sparas till nästa vecka.
2. **Matsedel**. Läs recepten, byt en rätt mot ett av dagens alternativ och jämför veckans uppskattade kostnad. Ändra portioner i ett recept för tillfällig omräkning eller bekräfta att den gemensamma handlingslistan ska uppdateras. Historiken visar sparade veckor och röstningsresultat.
3. **Handla**. Bocka av, lägg till eller redigera en vara. Tryck på varans mängd för att markera att den finns hemma eller ta bort den. Ändringar visas på den andra enheten efter några sekunder. En ändrad receptmängd markeras och varans tidigare avbockning återställs.
4. **Inställningar**. Bjud in via en engångslänk, spara matpreferenser och välj tema. Familjens skapare kan ändra gemensamma matval, skapa om förslag före första rösten och avsluta röstningen manuellt.

Grundinställningarna är två familjemedlemmar, tre förslag per dag måndag–torsdag, två middagsportioner och två extra matlådor. Max tillagningstid är 40 minuter. Fisk, skaldjur och bönor utesluts och rätter de senaste tre veckorna undviks. Budgetläget gäller uppskattningar upp till 35 kr per portion. Appen följer enhetens tema.

Nästa veckas förslag blir aktuella på fredag. Första öppningen därefter startar genereringen. Vid ett uteblivet eller underkänt AI-svar använder appen sin egen samling med 32 vardagsrecept, om tillräckligt många passar. Priserna i appen är uppskattningar. Kontrollera alltid ingredienser och produktmärkning vid allergi eller intolerans. AI-genererade recept kan inte garanteras vara allergisäkra.

## Utveckling och verifiering

På en utvecklingsdator eller i CI används Node.js 24.

```sh
npm ci
npm run dev
npm run lint
npm run typecheck
npm test
npx playwright install chromium
npm run e2e
npm run build
node scripts/check-secrets.mjs --dist
```

Utan Supabase-variabler öppnas en lokal förhandsvisning med reservrecept och en simulerad andra familjemedlem. Data i förhandsvisningen sparas bara i den aktuella webbläsaren. Det verkliga familjeflödet använder Supabase. TypeScript, enhets- och integrationstester samt Playwright täcker programlogik, databasmigrationen och webbläsarflödet. Autentiseringens HTTP-del och externa AI-svar är mockade i automatiseringen. Kör [sluttestet](SLUTTEST.md) i det egna Free-projektet för att verifiera riktiga tjänster och telefoner.

### DEV-001 · Kapacitet och manuell planering

Matvalet har plats för fyra aktiva hushåll och åtta aktiva medlemmar, med två medlemmar per hushåll. Upp till femton hushåll kan lagras, inklusive inaktiva. Migration `supabase/staged/202612110014_dev001.sql` körs efter 001–013. Den ersätter serverkontroller och bevarar befintliga hushåll, medlemskap, inbjudningar och historik. Om en installation redan ligger över en ny gräns behåller hushållen sin åtkomst. Åtgärder som ökar den berörda kapaciteten spärras vid gränsen.

Administratören skapar matförslag i veckovyn. Schemalagda anrop behandlar fortfarande pushnotiser, inklusive notisen om nya matförslag när de finns. Befintliga tider och notisval bevaras.

### DEV-002 · Receptkällor

Matvalet använder ReceptAPI med den interna katalogen som reserv när ReceptAPI är verifierat och aktiverat. Den äldre Cloudflare-baserade receptgenereringen har tagits bort. Se [DEV-002](DEV-002.md) för villkor, migration 015, serverinställningar och återstående kontroller.
