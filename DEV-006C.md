# DEV-006C · Lokalt bildbibliotek

Utgångspunkt är `7045417e630216c5bbb58af525f419cbe6d5ec9d` på `develop/v2.0.0`. Integrationen hör till [draft-PR #7](https://github.com/pbengtsson74/matvalet/pull/7).

## Bibliotek och integritet

| Del | Antal | Byte |
| --- | ---: | ---: |
| Godkända motiv i appbygget | 75 | 7 317 344 |
| Godkända reserver i källträdet | 5 | 479 470 |
| Hela den godkända leveransen | 80 | 7 796 814 |
| Tidigare kategoribilder och neutral illustration i appbygget | 13 | 307 479 |
| Bildfiler sammanlagt i byggd `food/` | 88 | 7 624 823 |

[`receptkopplingar.csv`](docs/dev-006c/receptkopplingar.csv) är den verifierade gruppmappningen. [Manifestet](docs/dev-006c/manifest.csv) innehåller individuella SHA-256-värden. Alla 80 bilder har avkodats och verifierats som WebP, 800 × 600 px och under 100 000 byte. Samtliga SHA-256-värden verifierades mot överlämningen. Produktionens och previews lokala byggresultat innehåller samma 75 godkända filer med oförändrade SHA-256-värden. Båda katalogversionerna av `kyckling-i-citronsas` använder IMG-001.

IMG-002, IMG-020, IMG-021, IMG-023 och IMG-024 ligger i `docs/dev-006c/food-reserves/`. De saknar körbara registerposter och finns utanför Vites publika katalog. Kontaktkartor och kontrollprotokoll ingår inte i bygget.

## Bildval och cache

`src/food-registry.ts` anger grupp, fil, kategori, verifierade namn och bildens nödvändiga ingredienser. `src/food.ts` provar exakt grupp, verifierat namn eller alias, deklarerat närbesläktat motiv, lämplig kategoribild och neutral illustration. Alla kandidater måste klara kategori- och ingrediensreglerna. Exakta ingredienskrav gör bildvalet konservativt när ett externt recept använder andra råvaror eller namn. En extern variant kan därför få en neutral bild.

Röstning, fastställd meny, receptdialog och kataloggranskning använder samma `FoodPhoto`. Historikens befintliga textvisning och egna middagsval behåller sin bildfria presentation. Bildkomponenten använder lazy loading och ersätter misslyckad avkodning eller en saknad resurs med en inbäddad lokal illustration.

Filerna hämtas relativt appens adress. Den befintliga service workern inkluderar filnamn och innehåll i versionsunderlaget, förladdar den neutrala illustrationen och cachar besökta bilder vid användning. Offline kan ett cachat motiv visas. För ett tidigare ohämtat motiv används den neutrala illustrationen. Cacheomfånget och PWA-identiteterna är oförändrade.

## Krav och acceptans

| Krav | Kontroll |
| --- | --- |
| IMG-INT-001–003 | 80 verifierade filer, 75 verifierade grupper och fem separata reserver |
| IMG-INT-004–005 | Parametriserade grupp- och aliastester samt test av närliggande motiv, kategori, neutral illustration och konflikter |
| IMG-INT-006–008 | Samma lokala motiv i röstning, recept och meny för två receptkällor. Chromium testar 404 och korrupta bilddata samt observerar externa bildanrop |
| IMG-INT-009–011 | Relativa sökvägar under `/matvalet/preview/`, mobil och Chromebook, båda teman, on-demand-cache, offline, tidigare kategori- och neutralbilder. Regression av PWA och autentisering |
| IMG-INT-012–013 | Ordinarie regressionssviter och nya bildtester. Bildintegrationen ändrar inget receptinnehåll eller databasschema |

| Acceptanskriterier | Underlag |
| --- | --- |
| AC-01–04 | Manifest, SHA-256, refererade filer och de två byggresultaten |
| AC-05–07 | Urvalsordning, ingredienskonflikter, alias, katalogversioner och syntetiskt ReceptAPI-recept |
| AC-08–11 | Chromium för vyövergångar, felhantering, nätverksanrop och offlinecache |
| AC-12–13 | Vitest, Playwright och ordinarie CI |
| AC-14 | GitHubs status för draft-PR #7 |

## Underlag för oberoende DEV-006D

- Öppna ett lokalt syntetiskt bygge från PR:ens slutcommit på mobil och Chromebook. Kontrollera ljus och mörk visning av samma motiv i röstning, receptdialog och fastställd meny.
- Jämför motivens råvara, tillbehör och beskärning med receptet och den godkända mappningen. Granska särskilt lång rättstitel, vegetariskt, fisk och skaldjur, samt två versioner av citronkycklingen.
- Kontrollera att egna middagar och historik behåller sin textvisning. Prova neutral illustration för en variant med en annan huvudråvara eller annat tillbehör.
- Besök ett motiv efter att service workern aktiverats. Öppna sedan motivet offline, jämför med ett ohämtat motiv och kontrollera att appen återhämtar sig när nätet återkommer.
- Ha manifestet till hands för stickprov på SHA-256 och kontrollera att reserv-ID:n saknas i bygget. Verkliga ReceptAPI-anrop, manuell visuell acceptans och installerad PWA på egna enheter återstår för respektive senare verifiering.
