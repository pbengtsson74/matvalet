# Primat-verifiering i en isolerad miljö

## Verkligt prov efter godkänd produktionsdriftsättning

Familjen har godkänt att det första autentiserade provet sker vid produktionsstart med den befintliga serverhemligheten `PRIMAT_API_KEY`. Låt den första behöriga genereringen hämta prisunderlag. Kontrollera i Supabase SQL Editor den härledda prisboken med frågan nedan och jämför ett recept med dess publicerade portionspris. Frågan läser enbart härledda priser och hämtar inga hemligheter.

```sql
select key as ravara, value->>'sek' as pris, value->>'unit' as enhet,
       value->>'area' as omrade, value->>'confirmed' as bekraftad,
       value->>'fetched' as hamtad, value->>'samples' as antal_prover
from public.mat_price_book, lateral jsonb_each(prices)
order by key;
```

En lokal median styrker att lokala produktprov användes. Härledda priser sparar inga butiksnamn, så den tabellen visar inte exakt vilka butiker som bidrog. Kontrollera den frågan separat med Primats egna butiksuppgifter när behörig åtkomst är tillgänglig. Om uppdateringen misslyckas fortsätter appen med föregående underlag eller reservpriser.

## Valfri separat testmiljö i Chrome

1. Öppna [Supabase Dashboard](https://supabase.com/dashboard) och välj **New project** i en organisation med planen **Free**. Skapa `matvalet-primat-test` med ett eget databaslösenord. Supabase dokumenterar två gratisprojekt totalt i organisationer där du är ägare eller administratör. Om plats saknas, behåll befintliga projekt och meddela det. [Projektgräns](https://supabase.com/docs/guides/platform/billing-on-supabase)
2. Öppna det nya projektets **Edge Functions → Secrets**. Spara en separat Primat-nyckel som `PRIMAT_API_KEY`. Skapa den i Primat och för in den direkt här. Bekräfta nyckeln via Primats e-post om Primat begär det.
3. Dela endast testprojektets **Project Reference ID** och bekräfta att det är ett separat Free-projekt. Projekt-ID:t ger ingen behörighet. Om godkänd Supabase-åtkomst för testprojektet saknas, förbered databasen via **SQL Editor → New query** genom att köra samtliga [versionshanterade migrationer](supabase/migrations) i filnamnsordning endast i testprojektet. En behörig operatör behöver sedan driftsätta utvecklingsgrenens `generate` i testprojektet. Använd separata testkonton. Den riktiga primatintegrationen kan testas med reservrecept och kräver därför inga Cloudflare-uppgifter i testprojektet.

Använd inga produktionsdata. Lämna den publika förhandsvisningen med syntetiska data. Inga API-nycklar, databaslösenord eller tjänstetokens behövs i chatten eller i dokumentationen.

## Kontrollerat mot dokumentation och källkod den 12 december 2026

- Det publika OpenAPI-kontraktet beskriver `stores/resolve` och `products`, med mängd, enhet, jämförpris och `confirmed_at` på produkter. Ett anrop till butikssökningen utan autentisering gav HTTP 401. Verklig autentisering, urval, lokal butikstäckning och produktpriser återstår. [OpenAPI](https://primat.nu/api/v3/openapi.json) · [Villkor](https://primat.nu/villkor)
- Kvoten för Free anges till 60 anrop per minut och 2 000 rader per dag. En uppdatering kan använda högst 45 anrop, varav ett är butiksuppslag. Högst 44 produktsökningar med högst 12 rader ger upp till 528 produktrader per försök. Med en separat nyckel och bara den här installationens trafik ryms det under Free-kvoten. Utan nya genereringar är förbrukningen 0. Vid minst en lämplig generering varje vecka är taket 45 anrop per sjudagarsperiod, 180 per 28 dagar och 225 i en kalendermånad med fem möjliga försök. Två familjemedlemmar, fel och manuella omgenereringar ger ingen extra prisreservation under spärren. [OpenAPI](https://primat.nu/api/v3/openapi.json)
- SQL reserverar samma prisrad atomärt och sätter spärren före API-anropet. Prisinsamlingen försöker först lokalt och därefter nationellt. Om ingen användbar ny median hittas behåller den föregående priset. Matchade enhetspriser multipliceras med förbrukad råvarumängd. Veckosumman summerar recepten med planerat portionsantal. Kassakostnad för hela förpackningar beräknas inte.
- Råvarumatchningen skiljer bland annat fläskfilé från fläskytterfilé och ost från riven ost. De 16 efterfrågade råvarorna prioriteras inom taket. För crème fraîche visas pris per kg; receptmängd i liter räknas vid behov med schablonen 1 kg/l. Produkter med en känd bekräftelse äldre än 30 dagar sorteras bort vid ny hämtning. Senast fungerande median kan fortfarande visas som äldre underlag. Vyn skiljer på bekräftelsedatum och hämtningstid, visar lokalt eller nationellt ursprung där det finns och anger när reservpriser används.
