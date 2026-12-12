# Releaseunderlag · Bengtssons Matval v1.0.0

Kandidaten identifieras av den commit som länkas i releaserapporten i Draft PR #2. Kolumnen visar vad som verifierats innan produktionsstart. Fysiska enhetstester och autentiserade driftkontroller följs upp i familjens användning enligt godkännandet.

| Krav | Underlag och status |
| --- | --- |
| MAT-001 Mina val | Veckoöversikt med eget val och förlopp. Täcks av Playwright. |
| MAT-002 Ändra röst | Kan ändras före familjens fastställande. Egen bekräftelse återställs. Behörighet, samtidighet och röstdöljning testas i databasen. |
| MAT-003 Personlig historik | Egna val, vinnare, utfall, utslagsröst och pauser visas. Saknad äldre uppgift markeras. Regressionstestat. |
| MAT-004 Exempelbilder | Godkänd bilddesign. Kategoribilder och laddning täcks av regressionssviten. |
| MAT-005 Gränssnitt | Godkänd design och navigation. Mobila storlekar, Chromebook-bredd och teman täcks av regressionssviten. |
| MAT-006 Namn | Bengtssons Matval används i app och produktionsmanifest. |
| MAT-007 Logotyp och appikon | Godkänd illustration används i appen och i installerbara ikoner. |
| MAT-008 Beständig inloggning | Supabase-session återöppnas, förnyas och avslutas i mockad Playwright. Fysisk installerad PWA på Android, iPhone och Chromebook följs upp under användningen. |
| MAT-009 Willys | Manuellt godkänd på `d23a3b1`. Kopiering till Listsök och länk till startsidan. HTTP 403 från testmiljön vid direktanrop till Willys. |
| MAT-010 Coop | Manuellt godkänd på `d23a3b1`. Formaterad kopiering och öppning av Coop Handla. Produktval görs i Coop. |
| MAT-011 Planeringsuppehåll | En eller flera dagar och veckor. Pausade dagar räknas bort, inklusive vid årsskifte. |
| MAT-012 Primat | Råvarumatchning, mängder, bekräftelsedatum, lokal/nationell prioritering, felvägar och anropstak testade med mock. Verklig autentisering och prisutfall kontrolleras vid godkänd produktionsstart. |
| MAT-013 Veckonavigering och uppehåll | Manuellt godkänd på `37683df`. Nyare regressioner täcker paus och återaktivering. |
| MAT-014 Synkronisering av Mina val vid byte | Manuellt godkänd på `37683df`. Synkronisering, handlingslista och ursprunglig röst regressionstestade. |
| MAT-015 Fastställda kort | Manuellt godkänd på `bf7e05b`. Infällda detaljer skiljer egen röst, vinnare och aktuell rätt. |
| MAT-016 Hemma | Manuellt godkänd på `d23a3b1`. Båda användarnas läge och exportfiltrering regressionstestade. |
| MAT-017 Receptbyte, slumpning och begränsningar | Enskilt förslag eller hela dagen kan ändras av administratören innan någon röstat på dagen. Tillfälliga uteslutningar gäller en vecka och kräver en vecka utan röster. Befintliga permanenta preferenser och allergiregler används vid ny generering. Servern låser ändringen, bevarar andra dagars röster och tar inga nya AI-försök utanför kvoten. Kontrollera alltid ingredienser och produktmärkning. |
| MAT-018 Veckoplanering och notiser | Manuellt godkänd 8/8. Manuell planering fungerar utan Cron och push. Verklig drift på installerade enheter verifieras efter publicering. |

## Kontroller vid produktionsstart

1. Kontrollera adress, service worker och att båda ursprungliga kontona ser sin familj, historik och sina inställningar.
2. Skapa förslag, välj en rätt, bekräfta med båda kontona och kontrollera att handlingslistan synkroniseras. Kontrollera att gamla röster och tidigare historik bevarats.
3. Läs första autentiserade Primat-resultatet enligt [verifieringsguiden](PRIMAT-VERIFIERING.md). Vid avbrott, bekräfta att reservunderlaget fortfarande gör appen användbar.
4. Aktivera Cron och prova testnotis på två installerade enheter. Kontrollera nästa faktiska schematillfälle och klick till rätt vecka.
5. När grundkontrollerna är godkända, tagga exakt det verifierade produktionsbygget som `v1.0.0` och skapa GitHub Release. Samla fel och förbrukning efter en, två och tre veckor inför v1.0.1.

Se [releaseplanen](RELEASEPLAN.md) för migrationsordning, gratisgränser, aktivering och återställning.
