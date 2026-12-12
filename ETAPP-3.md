# Etapp 3 · Willys och Coop

Öppna **Handla** och välj **Handla hos Willys eller Coop**. Listan visar som standard varor som återstår att köpa. Avmarkera filtret för att även få med avbockade varor och varor som finns hemma. Kopiera listan och öppna önskad butik. Sök sedan efter varorna där. Om kopieringsknappen blockeras går det att markera och kopiera texten i dialogen.

Exporten har en rad per produkt och kompatibelt måttslag. Den använder den redan synkroniserade handlingslistan, inklusive manuella ändringar och den aktuella matsedelns portioner. Exporten ändrar inga uppgifter och skickar inga listdata till butiken. Butikslänkarna öppnas i en ny flik.

Markera en vara direkt med **Hemma** på varuraden. Tryck igen för att återställa den till att behöva köpas. Båda användarna ser samma markering.

## Kontrollerat stöd

- **Willys:** den officiella Listsök-sidan beskriver inklistring av en produkt per rad eller separerad med kommatecken. Välj **Kopiera produktnamn**, öppna **Willys Listsök** och klistra in texten. Appen använder en rad per unikt namn och behåller den fullständiga listan med mängder. Välj **Öppna Willys startsida** om Listsök inte är åtkomligt. Testmiljön har fått HTTP 403 vid anrop till butikens sidor. Slutsteget i Willys behöver därför kontrolleras i en webbläsare med åtkomst. [Listsök](https://www.willys.se/artikel/listsok)
- **Coop:** den officiella webbshopen gick att öppna. Inget offentligt stöd kunde verifieras för att skriva till en användares lista eller varukorg, importera extern listtext eller djuplänka med en lista. Appen erbjuder manuell kopiering och en länk till webbshopen. [Handla online](https://www.coop.se/handla/) · [Kundservice](https://www.coop.se/kundservice/) · [Köpvillkor](https://www.coop.se/handla/kopvillkor/)

Lösningen kräver inga nya tjänster, API-nycklar eller databasmigrationer.
