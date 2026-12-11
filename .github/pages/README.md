# Pages-förhandsvisning

Pages publicerar ett paket för hela repositoryt. Produktionsflödet kopierar den
byggda förhandsvisningen från grenen pages-preview-assets till katalogen
preview/ före uppladdning. Bygget avbryts om förhandsvisningspaketet saknas
eller om dess isoleringskontroller misslyckas.

Det separata förhandsvisningsflödet kopierar de befintliga publika
produktionsfilerna enligt production-snapshot.json. Det verifierar filernas
SHA-256 före publicering och gör ingen Supabase-driftsättning. Om produktionen
har uppdaterats sedan inventeringen måste inventeringen förnyas innan detta
flöde kan användas igen. Vanliga produktionspubliceringar kräver ingen
förnyelse av inventeringen. Båda flödena använder samma samtidighetsgrupp.

För att uppdatera förhandsvisningen, bygg utvecklingskoden med npm run
build:preview och lägg endast innehållet i dist-preview på grenen
pages-preview-assets. Förhandsvisningen använder eget manifest-id, ett
underordnat service worker-scope samt egna nycklar för cache och webblagring.
