# MAT-020 · Pilot för Matvalets receptkatalog

Den godkända förstudien finns i commit `4aff62d99bf3db65b3eca64db6b865c20a1335ba`. Den här begränsade piloten utgår från de reviderade kraven. Matvalet är privat, med 4–5 hushåll vid start, maximalt 10 och kontrollerade inbjudningar vid framtida breddning. Ingen öppen registrering ingår i denna etapp. Hushållens data ska fortsatt vara separerade.

## Vad som går att granska

Piloten på [catalog.html](https://pbengtsson74.github.io/matvalet/preview/catalog.html) är en separat sida i den isolerade förhandsvisningen. Den innehåller 12 godkända recept i 12 rättgrupper och 13 versioner. Det finns ingen databasanslutning, AI, pris-API eller aktivering av ny veckoplanering. Använd **Prova granskningsbeslut** för att skapa, avvisa eller godkänna ett testutkast och avpublicera vald version. Tillståndet gäller bara i fliken tills den laddas om. Ett pågående eller avvisat utkast ersätter inte en tidigare godkänd version. En avpublicerad aktuell version faller inte automatiskt tillbaka till en äldre version. Valideringen körs även före urval till den godkända katalogen.

Befintliga rättnamn och versioner har egen beständig nyckel samt granskad rättgrupp. Inga familjeuppgifter ingår. Det finns portionsväljare, prov för att matcha uteslutningar och en handlingslista som använder Matvalets befintliga summering. Pilotens data är redaktionellt granskade från befintlig samling och en versionerad, licenskontrollerad extern källa. Granskningen gäller uppgifterna på papper. Ingen fysisk provlagning eller allergisäkerhetscertifiering har gjorts. För sammansatta varor måste produktmärkning och eventuella spår kontrolleras. Provfiltret visar träffar i de granskade uppgifterna och använder ingen automatisk allergisäkerhetsklassning för veckoplanering.

## Källor och licenskontroll

| Innehåll | Kontroll och beslut |
| --- | --- |
| 11 recept från Matvalets befintliga reservsamling | Frysta receptposter från den godkända appens källa. Varje post har dokumenterad kontroll av rättgrupp, mängd/enhet, tillagningstid, steg och ingrediensklassning. Recepten granskades mot uppgivna mängder. Tacopannans krydda förtydligades till paprikapulver och en andra version av citronkycklingen förtydligar användningen av den angivna citronen. Inga nya AI-recept skapades. |
| Tunna pannkakor | Individuellt granskat från [Kokboken/Pannkaka, revision 21243](https://sv.wikibooks.org/w/index.php?title=Kokboken%2FPannkaka&oldid=21243), med [bidragshistorik](https://sv.wikibooks.org/w/index.php?title=Kokboken%2FPannkaka&action=history). Sidans textlicens [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) följer den strukturerade textbearbetningen. Fyra portioner och råvarorna kommer från källan. Matvalet strukturerar svenska enheter, fördelar det angivna smöret och anger uppskattad total tillagningstid. Källhänvisning, ändringar och licens visas i piloten. Inga foton eller serveringsförslag från källan ingår. |
| Lokala exempelbilder | Endast befintliga lokala MAT-004-kategoribilder används i de elva egna recepten. Bilderna märks som exempelbilder. Bildrätten behandlas separat från recepttexten. Källan till pannkakorna har bildmaterial som inte licensgranskats för piloten och posten visas utan foto. |
| Övriga receptkällor | ICA, Coop, Arla, Köket.se och Tasteline importeras inte. Ingen automatisk hämtning av ogranskade recept förekommer. |

## Prisgrund och Primat

Katalogen använder Matvalets interna råvaruprislista och svenska enheter. Portionsskalning, receptkostnad och handlingslista använder samma basvärden. Saknade specifika prisposter skattas med befintliga kategoripriser. Piloten visar avrundade uppskattningar i hela kronor, och skiljer förbrukad mängd från inköp av hela förpackningar. Underliggande uppgifter räknas innan presentationen avrundas. Hushållen behöver inte ändra någon prisinställning.

Primats offentliga [villkor](https://primat.nu/villkor), [planer](https://primat.nu/data) och [API-dokumentation](https://primat.nu/api/v3/openapi.json) kontrollerades på nytt den 12 december 2026. Free anger 60 anrop per minut och 2 000 rader per dag. Free beskrivs som utveckling, test och enklare appar, med synlig attribution där uppgifterna visas. Basic beskrivs som nivån för appar i drift mot användare. Villkoren spärrar vidareutlämnande som dataset eller eget pris-API och beskriver den egna synkroniserade databasen som avsedd för eget bruk.

| Tänkt användning | Slutsats |
| --- | --- |
| En privat familj, befintlig produktion | Kvoten räcker och användningen kan falla under ”enklare appar”. Källan ger ingen entydig produktionsklassning för just Matvalets användning. Tillåtelsen är därför ännu obekräftad. Befintlig drift har lämnats orörd i denna etapp. |
| 4–5 privata, separata hushåll, upp till 10 | En delad sjudagarsprisbok ryms tekniskt inom kvoten, men Free-användning för flera självständiga hushåll har inte kunnat bekräftas. Använd intern prisbok som standard. Tillåt Primat som frivilligt komplement om leverantören uttryckligen bekräftar kostnadsfri användning för den tänkta driften och attribueringen uppfylls. Ingen betalplan aktiveras. |

Ingen leverantör har kontaktats och ingen produktionsnyckel eller uppgradering har använts. En eventuell klarteckenfråga kan beskriva en privat inbjudningsstyrd webbapp med högst tio hushåll, serverbaserade härledda råvarupriser, synlig attribution och utan export av Primats dataset. Uteblivet klartecken blockerar inte Matvalet. Den interna prisboken räcker för planering, prisuppskattning och handlingslista.

## Kapacitet upp till tio hushåll

Samma modell som i förstudien med två konton per hushåll, 15 synliga minuter per konto och dag, 30 dagar och cirka 20 KiB per snapshot. Trafiken är modellberäknad, så mät faktiska svar och användning före breddning. Baslinjens mängder omfattar endast polling. Login, ändringar och övrigt räknas separat.

| Hushåll | 5 s i alla synliga vyer, snapshots/mån | Utgående trafik i modellen | Med 30 s under halva den synliga tiden, snapshots/mån | Ny utgående trafik |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 10 800 | 0,22 GB | 6 300 | 0,13 GB |
| 4 | 43 200 | 0,88 GB | 25 200 | 0,52 GB |
| 5 | 54 000 | 1,11 GB | 31 500 | 0,65 GB |
| 10 | 108 000 | 2,21 GB | 63 000 | 1,29 GB |

I det tidigare lagringsscenariot med 80 KiB per hushållsvecka, 52 veckor och 30 MiB fast överhead blir uppskattningen 49–53 MB vid 4–5 hushåll och 74 MB vid 10. Vid aktiverad Cron och planerad Edge-budget ger modellen högst cirka 8 740 Edge-anrop/mån vid fem hushåll och 8 840 vid tio, före ovanliga toppar. Det ryms inom modellens antaganden och [Supabase Free](https://supabase.com/pricing). Begränsa anslutning med serverkontrollerade inbjudningar när den etappen godkänts. Kontrollera RLS med två hushåll och följ egress, svarsstorlek och lagring. En delad Primat-prisbok skulle använda högst cirka 225 anrop/månad. Intern prisbok och lokala kataloguppdateringar kräver noll externa pris- eller receptanrop vid planering.

### Separat, liten pollingändring inför fler hushåll

Behåll fem sekunder i Mina val, Handla och aktiva veckovyer där den andra hushållsmedlemmens ändringar ska synas. Använd 30 sekunder i Historik och Inställningar om det är aktuella synliga vyer. Pausa pollingen när dokumentet är dolt, som idag, och gör en omedelbar hämtning vid synlighet, fokus, återanslutning, veckobyte och efter egen sparning. Växla intervallet när vyn ändras. Behåll befintlig sekvenskontroll så att försenade svar inte ersätter en ny vecka. Polling ändras först i en egen patch. Verifiera med två konton att röst, avbockning och omplanering fortfarande syns inom dagens intervall, och kontrollera att vybyte och återfokus inte behöver vänta på långsamma intervallet. Modellen ovan visar effekten om halva tiden ligger i långsam vy. Om bara en fjärdedel av tiden gör det blir besparingen cirka 21 procent.

## Vägen till 80–120 olika rättgrupper

1. Börja med de 12 pilotgrupperna. Granska den återstående reservsamlingen mot stabila rättgrupper, mätta basråvaror och tillagningssteg. Räkna endast nya godkända grupper. Kör en första allergi- och tidsmatris för att hitta tydliga luckor.
2. Gör fyra till sex redaktionella omgångar om 12–16 unika godkända grupper vardera. Vid 12 per omgång, sex omgångar och tolv pilotgrupper finns 84 grupper. Sex omgångar med 16 ger 108. Fortsätt med en sista begränsad komplettering om filtertäckningen behöver nå den övre delen av målintervallet. Lägg tid på granskning, portionskontroll och vid behov provlagning. Prioritera prisvärda vardagsrätter, vegetariska alternativ, olika proteiner och kort tillagningstid.
3. Fortsätt med egna dokumenterade recept och verifierade wiki-poster med spårbar licens. Dubbletter och obekräftade allergenuppgifter ingår inte i måltalet. Spela upp planeringsscenarier med svenska hushållsfilter och redovisa hur många distinkta grupper som faktiskt återstår. Första produktionstestet kräver separat godkännande av urval, datalagring och säkerhet.

MAT-021–024, produktionsmigrering och ny veckoplanering väntar på manuellt godkännande.

## Manuellt slutgodkännande

Projektägaren godkände samtliga sex punkter utan anmärkning för commit `74db14182a1bd12c3079055b8af0e8f6367e0a3a`. Godkännandet omfattar pilotens funktionalitet och katalogstruktur. Nästa etapp och den återstående slutliga kataloggranskningen beskrivs i [MAT-021–024](MAT-021-024.md).
