# Manuellt omtest av MAT-013 och MAT-014

Använd den publika förhandsvisningen med syntetiska testdata. Börja under **Inställningar → Testdata → Återställ förhandsvisningen**. Det rensar bara förhandsvisningens testdata i den aktuella webbläsaren.

## MAT-013: Planeringsuppehåll

- [ ] Öppna **Mina val → Nästa vecka** och kontrollera datumintervallet. Pausa en enskild planerad dag under **Inställningar → Planeringsuppehåll**. Efter sparandet ska Mina val öppnas på den berörda veckan, visa dagen som **Överhoppad** och räkna bort den från förloppet. Ladda om sidan och kontrollera samma vecka och status.
- [ ] Återaktivera dagen. Gå tillbaka till aktuell vecka, rösta och simulera den andra familjemedlemmen för att fastställa matsedeln.
- [ ] Försök pausa en dag i den fastställda veckan. Kontrollera att varningen förklarar att veckan är låst och att matsedeln finns kvar.
- [ ] Pausa hela nästa vecka medan den aktuella är låst. Öppna **Mina val** och **Handla** på den pausade veckan. Kontrollera att veckan visas som ett uppehåll med 0 kr i planerad råvarukostnad, utan röstning, matförslag eller inköp.
- [ ] Lägg ett intervall över ett årsskifte och bläddra mellan veckorna. Återaktivera intervallet och kontrollera att berörda planerade dagar återkommer. Använd **Till aktuell vecka** för att kontrollera att den tidigare fastställda matsedeln finns kvar.

## MAT-014: Ändrad röst och bytt rätt

- [ ] Börja om via återställningen. Välj en maträtt och kontrollera att den syns direkt i **Mina val** och finns kvar efter omladdning.
- [ ] Bekräfta egna val. Använd **Ändra val** innan den andra personen har bekräftat. Kontrollera att den nya rösten visas och att egen bekräftelse behöver göras på nytt.
- [ ] Fastställ matsedeln. Välj **Byt rätt** på en dag och spara. Kontrollera samma dags **Egen röst**, **Vann** och **Aktuell rätt** i Mina val. Öppna **Aktuellt recept** och kontrollera portionspriset. Kontrollera ändringen i matsedeln, totalkostnaden och handlingslistan. Ladda om och kontrollera att både originalrösten och bytet finns kvar.
- [ ] I en separat godkänd tvåkontomiljö, kontrollera att uppehåll och den aktuella rätten syns för båda kontona efter uppdatering. Den andra personens individuella röster ska förbli dolda före fastställande.

Backendrättelsen är versionshanterad i `202612110004_week_navigation.sql` och körs först efter separat godkännande, efter etapp 2-migrationerna. Den uppdaterar befintliga funktioner utan att skriva om sparade röster, maträtter eller uppehåll.
