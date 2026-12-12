# Arkitektur för Bengtssons Matval – v1.0.0, etapp 1

React och TypeScript byggs med Vite. GitHub Pages serverar statiska filer. Supabase hanterar autentisering och PostgreSQL. Appen hämtar en familjeavgränsad ögonblicksbild vid start, efter ändringar och var femte sekund när den är synlig. React-klienten använder projektets publicerbara nyckel. Serverbekräftelse krävs innan ändringar visas som sparade. Service workern cachelagrar appskalet och autentiserade svar hämtas via nätet. Uppdateringen tas i bruk nästa gång alla flikar för Bengtssons Matval är stängda och appen öppnas igen.

## Databas

| Tabell | Innehåll och integritet |
| --- | --- |
| `families`, `members` | Inställningar, nästa utslagsberättigade plats och medlemskap. En unik plats per familj och ett medlemskap per konto. |
| `invites` | Inbjudans SHA-256-hash, utgångstid och tidpunkt för förbrukning. En ny länk ersätter den gamla. |
| `weeks`, `generation_log` | Unik ISO-vecka per familj, generationens status, källa, kvot och tillfälligt lås. |
| `recipes`, `ingredients`, `proposals` | Receptdata, exakta mängder och varugrupper, samt unika förslagsplatser per vecka och dag. |
| `votes`, `ballots` | En röst per konto, vecka och dag. En bekräftelse per konto och vecka. |
| `meals` | En vinnare per vecka och dag. Ursprunglig vinnare och utslagsmotivering sparas vid manuellt byte. |
| `shopping` | Materialiserad sammanställning, gemensamma avbockningar, hemmavaror, redigerade mängder och egna varor. |
| `ratings` | Favorit, gillar eller vill undvika per användare och receptnamn. |

Migreringen aktiverar RLS och stänger direktåtkomsten på alla familjetabeller. Databasfunktionerna kontrollerar `auth.uid()`, familj och vid behov administratörens fasta medlemsplats. Ögonblicksbilden visar den egna rösten och andra medlemmars bekräftelsestatus. Individuella röster returneras först efter att samtliga har bekräftat. Vid administrativ stängning används befintliga val och resultatmotiveringen sparas.

Röster, sluträkning och ändringar av matsedeln låser familjen och veckan i samma ordning. Resultat, nästa utslagsröst och handlingslista skrivs i en transaktion. Vid oavgjort går turen till nästa medlem med röst på ett delat förstaplatsalternativ. Vid noll röster väljs dagens första förslag. En upprepad bekräftelse kan inte skapa ytterligare en matsedel.

Handlingslistan summerar gram, volym i ml och styck var för sig. Kända alias, exempelvis kycklingfiléer, får ett gemensamt namn. Gul lök och rödlök har skilda nycklar. Egna varor ligger kvar. Oförändrade beräknade mängder behåller användarändringar. En ny grundmängd återställer tidigare mängdjusteringar, hemmastatus och avbockning och markerar varan.

## Generering

1. Edge Function `generate` validerar användarens token med Supabase Auth. En databasfunktion med åtkomst enbart för `service_role` verifierar familjen, reserverar nästa veckas körning och räknar AI-anropet innan det görs.
2. Ett anrop försöker generera hela veckan. Databasen medger högst tre AI-anrop per familj och vecka. Fel och manuella omgenereringar förbrukar försöket när ett AI-anrop reserverats. Ett tillfälligt lås tar bort parallella körningar. När det löper ut kan en ny körning ta över och gamla svar kan inte skrivas.
3. JSON-schemat begränsar fält och typer. Servervalideringen kontrollerar antal rätter, unika rättsnamn, ingredienser, mängder, enheter, steg, portionsantal, tid, budget, undvikanden och historik. Kända allergener och benämningar kontrolleras mot receptet. Det behövs fortfarande kontroll av produktmärkning och korskontaminering.
4. Ett tomt, avbrutet eller underkänt AI-svar ersätts av filtrerade reservrecept. Om samlingen har för få passande förslag visas ett begripligt fel. En ändring i matinställningarna under generering förhindrar att den gamla körningen publiceras.

## Kostnad och databehandling

Kontrollerade leverantörsdokument den 11 december 2026.

- **Supabase Free** anger två aktiva gratisprojekt, 500 MB databas, 5 GB utgående trafik, 50 000 aktiva användare per månad och 500 000 Edge Function-anrop per månad. Edge Functions har 150 sekunders maximal körtid på Free. Projekt kan pausas efter en veckas inaktivitet. Appen genererar vid första öppningen efter veckosläppet eftersom Supabase Free inte kan garantera schemakörning under en paus. [Priser](https://supabase.com/pricing) · [Funktionsgränser](https://supabase.com/docs/guides/functions/limits) · [Cron](https://supabase.com/docs/guides/cron)
- **Gemini**. Googles prissida visar en gratisnivå för Gemini 3.1 Flash-Lite med en modellgräns på 65 536 utdatatoken och projektspecifika kvoter i AI Studio. För motsvarande användning i Sverige kräver Googles villkor betalda tjänster när API-klienter görs tillgängliga för användare inom EES. Därför använder Bengtssons Matval leverantören nedan. Utanför EES, Schweiz och Storbritannien kan Google på gratisnivån använda innehåll för produktutveckling och mänskliga granskare kan behandla det. Inom de angivna områdena hänvisar datavillkoren till reglerna för betalda tjänster, även för obetald kvot. [Priser](https://ai.google.dev/gemini-api/docs/pricing) · [Kvoter](https://ai.google.dev/gemini-api/docs/rate-limits) · [Villkor](https://ai.google.dev/gemini-api/terms)
- **Cloudflare Workers AI**. Free har 10 000 Neurons per dygn. Llama 3.3 70B FP8 Fast har 24 000 tokens kontext och dokumenterat JSON-schema. Ett svar begränsas till 12 500 tokens, motsvarande högst cirka 2 561 Neurons för utdata, plus indata. Cloudflare anger 300 textanrop per minut för Free och noll datalagring vid vanlig inferens, med avgränsade undantag. Leverantören uppger att innehållet inte används för modellträning. Appen använder den direkta API-rutten. [Pris och kvot](https://developers.cloudflare.com/workers-ai/platform/pricing/) · [Modell](https://developers.cloudflare.com/workers-ai/models/llama-3.3-70b-instruct-fp8-fast/) · [Gränser](https://developers.cloudflare.com/workers-ai/platform/limits/) · [Datavillkor](https://developers.cloudflare.com/workers-ai/platform/data-usage/)
- **GitHub Pages**. GitHub Free stöder Pages med ett publikt repository. Familjeuppgifter och hemligheter ligger utanför GitHub. För privat källkod kan Cloudflare Pages Free användas med ett privat GitHub-repository och samma Vite-bygge. GitHub Actions kör verifiering vid PR och ändringar på huvudbranchen. Publicering sker vid manuell körning. Byggartefakter sparas en dag och städas ned till högst två efter publiceringsförsök. [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) · [Cloudflare Pages Free](https://developers.cloudflare.com/pages/platform/limits/)

AI får matrelaterad information. Appen skickar inga profilnamn, e-postadresser, användar-id:n eller familje-id:n. Preferensfält som användarna skriver själva matchas mot ett matordförråd före överföring. Fullständiga undvikanden och allergier kontrolleras alltid lokalt i Edge Function före publicering. Sätt **Använd AI för matförslag** till av om ni vill köra enbart med reservrecept.
