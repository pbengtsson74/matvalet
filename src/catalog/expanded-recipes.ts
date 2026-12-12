import { type Ingredient, type Recipe } from '../../supabase/functions/_shared/domain.ts'
import type { CatalogEntry } from './catalog'

type Amount = [name: string, quantity: number, unit: string]
type Draft = [id: string, name: string, minutes: number, style: string, ingredients: Amount[], steps: string[]]

const produce = 'kålrot butternutpumpa potatis morot broccoli paprika spenat champinjoner vitkål gurka citron zucchini aubergine sötpotatis gröna-ärtor blomkål purjolök rödlök rödbeta äpple ingefära tomat vitlök gul-lök selleri rotselleri palsternacka grönkål dill persilja lime sallad majs apelsin ananas sparris'.split(' ').map(item=>item.replaceAll('-',' '))
const meat = ['kycklingfilé','kycklinglårfilé','kycklingfärs','nötfärs','blandfärs','lövbiff','fläskytterfilé','fläskfilé','fläskfärs','falukorv','bacon','skinka','fläskkotlett','chorizo','fläskkarré']
const dairy = ['ägg','mjölk','smör','riven ost','matlagningsgrädde','crème fraîche','naturell yoghurt','halloumi','fetaost','mozzarella','ricotta','parmesan']
const spices = ['salt','svartpeppar','oregano','spiskummin','paprikapulver','curry','timjan','kanel','gurkmeja','chiliflakes','senap','sojasås','sesamfrön','vinäger','honung','röd currypasta','dijonsenap','dillfrö','koriander','salvia']
const bread = ['tortillabröd','pitabröd','hamburgerbröd','ströbröd','panko','surdegsbröd']
const seafoodIngredients = ['laxfilé','torskfilé','sejfilé','räkor','makrill','sardiner']
const group=(name:string):Ingredient['group']=>produce.includes(name)?'Frukt och grönt':meat.includes(name)?'Kött och chark':dairy.includes(name)?'Mejeri och ägg':spices.includes(name)?'Kryddor och smaksättning':bread.includes(name)?'Bröd':seafoodIngredients.includes(name)?'Frysvaror':'Skafferi'

const chicken:Draft[] = [
  ["kyckling-fajitas", "Kycklingfajitas med paprika", 25, "Mexikanskinspirerat",
    [
      ["kycklingfilé",500,"g"], ["paprika",2,"st"], ["rödlök",120,"g"], ["tortillabröd",8,"st"],
      ["lime",1,"st"], ["spiskummin",2,"g"], ["rapsolja",1,"msk"], ["salt",2,"g"],
    ],
    [
      "Strimla kyckling, paprika och rödlök. Stek kycklingen i oljan med spiskummin och salt tills den är genomstekt.",
      "Lägg i paprika och rödlök och stek ytterligare fem minuter. Pressa över lime.",
      "Värm bröden och fyll dem. Packa bröden separat från fyllningen till matlådan.",
    ],
  ],
  ["kyckling-peppargryta", "Kycklinggryta med svartpeppar och äpple", 30, "Svensk husmanskost",
    [
      ["kycklinglårfilé",500,"g"], ["äpple",150,"g"], ["gul lök",120,"g"], ["svartpeppar",3,"g"],
      ["matlagningsgrädde",2.5,"dl"], ["potatis",800,"g"], ["rapsolja",1,"msk"], ["salt",4,"g"],
    ],
    [
      "Koka potatisen mjuk i vatten. Tärna äpplet och hacka löken.",
      "Bryn kycklingbitarna i oljan. Fräs löken mjuk med svartpeppar.",
      "Tillsätt äpple, grädde och salt. Sjud tills kycklingen är genomstekt och servera med potatisen.",
    ],
  ],
  ["kyckling-sate", "Jordnötskyckling med gurka och ris", 30, "Sydostasiatiskt inspirerat",
    [
      ["kycklingfilé",500,"g"], ["jordnötssmör",65,"g"], ["kokosmjölk",3,"dl"], ["lime",1,"st"],
      ["gurka",1,"st"], ["ris",270,"g"], ["rapsolja",1,"msk"], ["salt",3,"g"],
    ],
    [
      "Koka riset enligt paketet. Skär gurkan i skivor.",
      "Skär kycklingen i bitar och bryn i oljan. Rör ner kokosmjölk, jordnötssmör och salt och sjud tills kycklingen är genomstekt.",
      "Pressa lime i såsen och servera med ris och gurka.",
    ],
  ],
  ["kyckling-schnitzel", "Kycklingschnitzel med ärtor och potatis", 35, "Centraleuropeiskt inspirerat",
    [
      ["kycklingfilé",500,"g"], ["potatis",750,"g"], ["gröna ärtor",280,"g"], ["ägg",1,"st"],
      ["ströbröd",70,"g"], ["vetemjöl",35,"g"], ["rapsolja",3,"msk"], ["citron",1,"st"],
      ["salt",4,"g"],
    ],
    [
      "Koka potatisen och lägg i ärtorna de sista två minuterna.",
      "Dela filéerna på längden i tunna skivor. Salta och vänd varje skiva i mjöl, uppvispat ägg och ströbröd.",
      "Stek i oljan i två omgångar tills paneringen är gyllene och kycklingen genomstekt. Servera med potatis, ärtor och citron.",
    ],
  ],
  ["kyckling-kokoscurry", "Röd kycklingcurry med blomkål", 30, "Thailändskt inspirerat",
    [
      ["kycklinglårfilé",480,"g"], ["blomkål",450,"g"], ["kokosmjölk",4,"dl"], ["röd currypasta",25,"g"],
      ["ris",260,"g"], ["rapsolja",1,"msk"], ["lime",1,"st"],
    ],
    [
      "Koka riset. Dela blomkålen och skär kycklingen i munsbitar.",
      "Fräs currypastan i oljan. Tillsätt kyckling och kokosmjölk.",
      "Lägg i blomkålen och sjud tills den är mjuk och kycklingen är genomstekt. Pressa över lime och servera med riset.",
    ],
  ],
  ["kyckling-merguez", "Kryddiga kycklingbiffar med rostade rotfrukter", 40, "Nordafrikanskt inspirerat",
    [
      ["kycklingfärs",500,"g"], ["morot",350,"g"], ["potatis",550,"g"], ["spiskummin",3,"g"],
      ["paprikapulver",3,"g"], ["ägg",1,"st"], ["ströbröd",25,"g"], ["rapsolja",2,"msk"],
      ["salt",4,"g"],
    ],
    [
      "Sätt ugnen på 225 °C. Skär rotfrukterna små, vänd dem i hälften av oljan och salta med hälften av saltet. Rosta cirka 25 minuter.",
      "Blanda färsen med ägg, ströbröd, kryddor och resten av saltet. Forma åtta flata biffar.",
      "Stek biffarna i resten av oljan tills de är genomstekta. Servera tillsammans med rotfrukterna.",
    ],
  ],
  ["kyckling-adobo", "Kyckling adobo med ris", 35, "Filippinskt inspirerat",
    [
      ["kycklinglårfilé",550,"g"], ["sojasås",0.5,"dl"], ["vinäger",0.5,"dl"], ["vitlök",4,"st"],
      ["svartpeppar",2,"g"], ["vatten",1.5,"dl"], ["ris",270,"g"], ["broccoli",350,"g"],
      ["rapsolja",1,"msk"],
    ],
    [
      "Koka riset och ångkoka broccolibuketterna separat.",
      "Bryn kycklingen i oljan och tillsätt hackad vitlök, soja, vinäger, peppar och vatten.",
      "Låt sjuda cirka 20 minuter tills kycklingen är genomstekt och såsen reducerad. Servera med ris och broccoli.",
    ],
  ],
  ["kyckling-jambalaya", "Jambalaya med kyckling och paprika", 40, "Louisianainspirerat",
    [
      ["kycklingfilé",450,"g"], ["ris",260,"g"], ["paprika",2,"st"], ["selleri",130,"g"],
      ["gul lök",120,"g"], ["krossade tomater",400,"g"], ["vatten",3,"dl"], ["rapsolja",1,"msk"],
      ["timjan",2,"g"], ["paprikapulver",3,"g"], ["salt",4,"g"],
    ],
    [
      "Bryn kycklingbitar i oljan och lyft upp dem. Fräs hackad lök, paprika och selleri med kryddorna.",
      "Rör ner ris, tomater, vatten och salt samt kycklingen. Koka under lock på svag värme i cirka 20 minuter.",
      "Kontrollera att riset är mjukt och kycklingen genomstekt. Låt vila under lock i fem minuter.",
    ],
  ],
  ["kyckling-katsu-bowl", "Kyckling och kålsallad i risbowl", 30, "Japanskinspirerat",
    [
      ["kycklingfilé",480,"g"], ["vitkål",350,"g"], ["morot",160,"g"], ["ris",260,"g"],
      ["sojasås",0.4,"dl"], ["vinäger",1,"msk"], ["honung",20,"g"], ["sesamfrön",15,"g"],
      ["rapsolja",1,"msk"],
    ],
    [
      "Koka riset. Strimla kål och riv morot.",
      "Stek strimlad kyckling i oljan tills den är genomstekt. Rör ihop soja, honung och vinäger och tillsätt hälften i pannan.",
      "Blanda resten av dressingen med kålen och moroten. Servera kycklingen, salladen och sesamfröna över ris.",
    ],
  ],
  ["kyckling-paprikash", "Ungersk paprikakyckling med kokt potatis", 40, "Ungerskinspirerat",
    [
      ["kycklinglårfilé",550,"g"], ["gul lök",180,"g"], ["paprikapulver",9,"g"], ["crème fraîche",180,"g"],
      ["vatten",1.5,"dl"], ["potatis",750,"g"], ["rapsolja",1,"msk"], ["salt",4,"g"],
    ],
    [
      "Koka potatisen. Fräs hackad lök i oljan tills den mjuknar.",
      "Dra pannan från värmen och rör ner paprikapulvret. Lägg i kyckling, vatten och salt och låt sjuda tills kycklingen är genomstekt.",
      "Rör ut crème fraîche i lite av den varma såsen, häll tillbaka den och värm före servering.",
    ],
  ],
  ["kyckling-linsgryta", "Tomatgryta med kyckling och röda linser", 35, "Vardagsmiddag",
    [
      ["kycklingfilé",380,"g"], ["röda linser",160,"g"], ["krossade tomater",400,"g"], ["vatten",5,"dl"],
      ["morot",250,"g"], ["gul lök",120,"g"], ["spiskummin",3,"g"], ["rapsolja",1,"msk"],
      ["salt",4,"g"],
    ],
    [
      "Skölj linserna. Finhacka lök och tärna morot och kyckling.",
      "Fräs lök och morot i oljan, lägg i kyckling och spiskummin och bryn lätt.",
      "Häll i tomater, vatten, linser och salt. Sjud cirka 20 minuter tills linserna är mjuka och kycklingen genomstekt.",
    ],
  ],
  ["kyckling-jordarts", "Kycklingfrikassé med purjo och ärtor", 35, "Svensk husmanskost",
    [
      ["kycklinglårfilé",500,"g"], ["purjolök",180,"g"], ["gröna ärtor",230,"g"], ["matlagningsgrädde",3,"dl"],
      ["vatten",1,"dl"], ["potatis",750,"g"], ["dill",15,"g"], ["rapsolja",1,"msk"],
      ["salt",4,"g"],
    ],
    [
      "Koka potatisen och skölj och skiva purjolöken.",
      "Fräs purjon varsamt i oljan och lägg i kycklingbitar, grädde, vatten och salt. Sjud tills kycklingen är genomstekt.",
      "Tillsätt ärtor och hackad dill mot slutet. Servera med potatisen.",
    ],
  ],
  ["kyckling-orzo", "Enpannekyckling med risoni och tomat", 30, "Medelhavsinspirerat",
    [
      ["kycklingfilé",450,"g"], ["risoni",270,"g"], ["krossade tomater",400,"g"], ["vatten",4,"dl"],
      ["spenat",100,"g"], ["gul lök",100,"g"], ["rapsolja",1,"msk"], ["oregano",2,"g"],
      ["salt",4,"g"],
    ],
    [
      "Bryn tärnad kyckling och hackad lök i oljan.",
      "Tillsätt risoni, tomater, vatten, oregano och salt. Sjud under lock och rör om några gånger.",
      "Vänd ner spenaten när pastan är mjuk. Kontrollera att kycklingen är genomstekt.",
    ],
  ],
  ["kyckling-cacciatore", "Jägarens kyckling med tomat och oliver", 40, "Italienskinspirerat",
    [
      ["kycklinglårfilé",550,"g"], ["oliver",75,"g"], ["krossade tomater",400,"g"], ["champinjoner",200,"g"],
      ["vitlök",3,"st"], ["potatis",750,"g"], ["rapsolja",1,"msk"], ["timjan",2,"g"],
      ["salt",3,"g"],
    ],
    [
      "Koka potatisen. Bryn kycklinglårfiléerna i oljan och lyft upp dem.",
      "Stek svamp och vitlök i samma panna. Lägg tillbaka kycklingen och tillsätt tomater, oliver, timjan och salt.",
      "Sjud under lock cirka 20 minuter tills kycklingen är genomstekt. Servera med potatisen.",
    ],
  ],
  ["kyckling-majs-soppa", "Kyckling- och majssoppa med potatis", 35, "Vardagsmiddag",
    [
      ["kycklingfilé",400,"g"], ["majs",300,"g"], ["potatis",500,"g"], ["purjolök",150,"g"],
      ["vatten",8,"dl"], ["matlagningsgrädde",2,"dl"], ["rapsolja",1,"msk"], ["salt",5,"g"],
    ],
    [
      "Fräs skivad purjo i oljan. Tillsätt små potatistärningar, vatten och salt, och koka cirka tio minuter.",
      "Lägg i små kycklingbitar och koka tills de är genomstekta och potatisen mjuk.",
      "Rör ner majs och grädde. Koka upp igen och servera.",
    ],
  ],
  ["kyckling-ingefara-nudlar", "Ingefärsnudlar med kyckling och vitkål", 25, "Östasiatiskt inspirerat",
    [
      ["kycklingfilé",450,"g"], ["risnudlar",250,"g"], ["vitkål",350,"g"], ["ingefära",25,"g"],
      ["morot",180,"g"], ["sojasås",0.4,"dl"], ["lime",1,"st"], ["rapsolja",2,"msk"],
    ],
    [
      "Tillaga nudlarna enligt förpackningen. Strimla kål, morot och kyckling.",
      "Stek kycklingen i oljan tills den är genomstekt. Tillsätt grönsakerna och finriven ingefära och stek några minuter.",
      "Vänd ner nudlar, soja och lime, värm ihop och servera.",
    ],
  ],
  ["grekisk-kyckling-med-potatissallad", "Kycklingspett med citronpotatissallad", 35, "Grekiskinspirerat",
    [
      ["kycklingfilé",550,"g"], ["potatis",800,"g"], ["rödlök",90,"g"], ["citron",1,"st"],
      ["persilja",20,"g"], ["rapsolja",2,"msk"], ["oregano",3,"g"], ["salt",4,"g"],
    ],
    [
      "Koka potatis i bitar. Blanda hälften av oljan, oregano, halva citronen och hälften av saltet med tärnad kyckling.",
      "Trä kycklingen på spett och stek runt om tills den är genomstekt.",
      "Vänd varm potatis med skivad lök, persilja och resten av citronen, saltet och oljan. Servera med spetten.",
    ],
  ],
  ["buffalo-kycklingpotatis", "Kryddig kyckling med sötpotatispommes", 40, "Amerikanskinspirerat",
    [
      ["kycklinglårfilé",550,"g"], ["sötpotatis",750,"g"], ["vitkål",280,"g"], ["vinäger",1,"msk"],
      ["rapsolja",2,"msk"], ["paprikapulver",4,"g"], ["chiliflakes",1,"g"], ["salt",5,"g"],
    ],
    [
      "Skär sötpotatisen i jämna stavar och rosta med hälften av oljan och saltet i 225 °C cirka 25 minuter.",
      "Blanda kycklingen med resterande olja, salt, paprikapulver och chili och stek eller baka tills den är genomstekt.",
      "Strimla kålen tunt och blanda med vinäger. Servera med kyckling och pommes.",
    ],
  ],
]

const vegetable:Draft[] = [
  ["potatis-purjolokssoppa", "Potatis- och purjolökssoppa med rostade frön", 30, "Svensk husmanskost",
    [
      ["potatis",800,"g"], ["purjolök",230,"g"], ["vatten",9,"dl"], ["matlagningsgrädde",2,"dl"],
      ["rapsolja",1,"msk"], ["solrosfrön",45,"g"], ["salt",5,"g"],
    ],
    [
      "Skölj och skiva purjon, tärna potatisen och fräs purjon i oljan.",
      "Tillsätt potatis, vatten och salt. Koka under lock tills potatisen är mjuk, cirka 15 minuter.",
      "Mixa soppan, värm med grädden och toppa med solrosfrön rostade i torr panna.",
    ],
  ],
  ["broccolisoppa-ost", "Broccolisoppa med potatis och ost", 25, "Svensk husmanskost",
    [
      ["broccoli",650,"g"], ["potatis",350,"g"], ["gul lök",120,"g"], ["vatten",8,"dl"],
      ["riven ost",100,"g"], ["rapsolja",1,"msk"], ["salt",5,"g"],
    ],
    [
      "Fräs hackad lök i oljan. Skala och tärna potatisen och koka den med löken, vatten och salt.",
      "Lägg i broccoli i bitar när potatisen nästan är klar. Koka fem minuter och mixa.",
      "Dra grytan från värmen och rör ner osten tills den smält.",
    ],
  ],
  ["tomat-linssoppa", "Röd linssoppa med tomat och spiskummin", 30, "Vardagsmiddag",
    [
      ["röda linser",260,"g"], ["krossade tomater",400,"g"], ["morot",250,"g"], ["gul lök",120,"g"],
      ["vatten",9,"dl"], ["spiskummin",3,"g"], ["rapsolja",1,"msk"], ["citron",1,"st"],
      ["salt",5,"g"],
    ],
    [
      "Tärna morot och lök och fräs i oljan med spiskummin. Skölj linserna.",
      "Häll i linser, tomater, vatten och salt. Sjud 18–22 minuter tills allt är mjukt.",
      "Pressa i citronen och servera soppan grov eller mixad.",
    ],
  ],
  ["bakpotatis-svamp", "Bakpotatis med krämig svampröra", 30, "Svensk vardagsmat",
    [
      ["potatis",1200,"g"], ["champinjoner",500,"g"], ["gul lök",100,"g"], ["crème fraîche",200,"g"],
      ["persilja",20,"g"], ["rapsolja",1,"msk"], ["salt",4,"g"],
    ],
    [
      "Picka fyra stora potatisar och kör dem i mikrovågsugn på hög effekt. Vänd efter sex minuter och fortsätt i korta intervaller tills de är mjuka.",
      "Fräs hackad lök och svamp i olja tills svampens vätska kokat bort. Rör ner crème fraîche, salt och hackad persilja.",
      "Skär ett kryss i potatisarna och fyll dem. Förvara fyllningen separat i matlåda.",
    ],
  ],
  ["gronkal-potatispytt", "Grönkålspytt med rödbetor och ägg", 35, "Svensk husmanskost",
    [
      ["potatis",750,"g"], ["rödbeta",400,"g"], ["grönkål",120,"g"], ["ägg",4,"st"],
      ["gul lök",120,"g"], ["rapsolja",2,"msk"], ["salt",4,"g"],
    ],
    [
      "Tärna potatis och rödbetor små. Förkoka rödbetorna cirka tio minuter och låt potatisen koka med sista fem.",
      "Häll av och stek rotfrukterna i det mesta av oljan med lök. Tillsätt strimlad grönkål och salt de sista minuterna.",
      "Stek äggen i resten av oljan tills vitan stelnat och lägg dem på pytten.",
    ],
  ],
  ["risotto-pumpa", "Pumpa- och parmesanrisotto", 35, "Italienskinspirerat",
    [
      ["butternutpumpa",650,"g"], ["risottoris",300,"g"], ["gul lök",120,"g"], ["parmesan",90,"g"],
      ["smör",30,"g"], ["vatten",10,"dl"], ["salt",5,"g"],
    ],
    [
      "Skala och tärna pumpan smått. Fräs hackad lök och pumpa i smöret.",
      "Rör i riset och tillsätt hett saltat vatten en slev i taget. Rör om mellan tillsatserna tills riset är krämigt och mjukt med lite kärna.",
      "Rör ner finriven parmesan och servera.",
    ],
  ],
  ["gnocchi-salvia", "Gnocchi med brynt smör och rostade grönsaker", 30, "Italienskinspirerat",
    [
      ["gnocchi",700,"g"], ["blomkål",500,"g"], ["smör",55,"g"], ["salvia",8,"g"],
      ["citron",1,"st"], ["rapsolja",1,"msk"], ["salt",4,"g"],
    ],
    [
      "Rosta blomkålsbuketter med olja och hälften av saltet vid 225 °C i cirka 20 minuter.",
      "Koka gnocchin enligt paketet. Bryn smöret på medelvärme tills det luktar nötigt och lägg i salvian sista halvminuten.",
      "Blanda gnocchi och blomkål med salviasmöret och smaka av med citron och resten av saltet.",
    ],
  ],
  ["mac-cheese", "Makaroner i ostsås med rostade ärtor", 30, "Amerikanskinspirerat",
    [
      ["pasta",350,"g"], ["riven ost",170,"g"], ["mjölk",5,"dl"], ["vetemjöl",32,"g"],
      ["smör",35,"g"], ["gröna ärtor",250,"g"], ["rapsolja",1,"msk"], ["salt",4,"g"],
    ],
    [
      "Koka pastan. Torka av tinade ärtor, vänd med oljan och rosta dem i 225 °C i cirka 12 minuter.",
      "Smält smöret, vispa i mjölet och tillsätt mjölken stegvis. Sjud under omrörning tills såsen tjocknar.",
      "Ta kastrullen från plattan och rör i ost och salt. Blanda med pasta och toppa med ärtor.",
    ],
  ],
  ["blomkal-bowl", "Rostad blomkålsbowl med citron och tahini", 35, "Mellanösterninspirerat",
    [
      ["blomkål",650,"g"], ["ris",270,"g"], ["morot",280,"g"], ["tahini",55,"g"],
      ["citron",1,"st"], ["vatten",0.6,"dl"], ["rapsolja",2,"msk"], ["spiskummin",3,"g"],
      ["salt",4,"g"],
    ],
    [
      "Koka riset. Dela blomkål och morot och rosta med olja, spiskummin och hälften av saltet vid 225 °C i cirka 25 minuter.",
      "Vispa ihop tahini, citronsaft, vatten och resten av saltet till en sås.",
      "Lägg grönsakerna på riset och ringla över såsen.",
    ],
  ],
  ["rodbetsbiffar-havre", "Rödbetsbiffar med havre och potatis", 40, "Svensk vardagsmat",
    [
      ["rödbeta",450,"g"], ["havregryn",100,"g"], ["ägg",2,"st"], ["gul lök",90,"g"],
      ["potatis",750,"g"], ["rapsolja",2,"msk"], ["salt",5,"g"],
    ],
    [
      "Koka potatisen. Riv rödbetorna fint, krama ur överflödig vätska och hacka löken.",
      "Blanda rödbetor, lök, havregryn, ägg och salt och låt stå fem minuter. Forma åtta tunna biffar.",
      "Stek i oljan på medelvärme tills biffarna håller ihop och är genomstekta. Servera med potatisen.",
    ],
  ],
  ["aubergine-feta", "Bulgur med rostad aubergine och fetaost", 35, "Medelhavsinspirerat",
    [
      ["aubergine",550,"g"], ["bulgur",280,"g"], ["fetaost",150,"g"], ["tomat",350,"g"],
      ["citron",1,"st"], ["persilja",20,"g"], ["rapsolja",2,"msk"], ["salt",3,"g"],
    ],
    [
      "Tärna auberginen och rosta med olja och salt i 225 °C cirka 25 minuter.",
      "Koka bulgurn enligt paketet. Tärna tomaterna och hacka persiljan.",
      "Vänd ihop bulgur, grönsaker och persilja med pressad citron och smula över fetaost.",
    ],
  ],
  ["spenat-feta-paj", "Spenat- och fetapaj", 55, "Grekiskinspirerat",
    [
      ["spenat",400,"g"], ["fetaost",150,"g"], ["ägg",4,"st"], ["matlagningsgrädde",2,"dl"],
      ["vetemjöl",195,"g"], ["smör",100,"g"], ["vatten",2,"msk"], ["salt",3,"g"],
    ],
    [
      "Mixa snabbt mjöl, kallt smör och vatten. Tryck ut i en pajform, nagga och förgrädda 10 minuter vid 200 °C.",
      "Tina eller fräs spenaten och pressa bort vätskan. Fördela den och fetaosten i skalet.",
      "Vispa ägg, grädde och salt och häll över. Grädda cirka 25 minuter tills fyllningen stannat.",
    ],
  ],
  ["linser-dal", "Röd linsdal med citronris", 30, "Indiskinspirerat",
    [
      ["röda linser",240,"g"], ["ris",240,"g"], ["kokosmjölk",3,"dl"], ["vatten",4,"dl"],
      ["ingefära",20,"g"], ["gul lök",120,"g"], ["gurkmeja",3,"g"], ["rapsolja",1,"msk"],
      ["citron",1,"st"], ["salt",4,"g"],
    ],
    [
      "Koka riset enligt paketet. Finhacka lök och ingefära och fräs i olja med gurkmeja.",
      "Tillsätt sköljda linser, kokosmjölk, vatten och salt. Sjud cirka 20 minuter och rör då och då.",
      "Pressa citron över riset och servera det med den mjuka dalsåsen.",
    ],
  ],
  ["kikart-bulgurgryta", "Kikärtsgryta med aprikos och bulgur", 30, "Nordafrikanskt inspirerat",
    [
      ["kikärter",500,"g"], ["bulgur",260,"g"], ["krossade tomater",400,"g"], ["torkade aprikoser",70,"g"],
      ["gul lök",120,"g"], ["kanel",2,"g"], ["spiskummin",3,"g"], ["rapsolja",1,"msk"],
      ["vatten",1,"dl"], ["salt",4,"g"],
    ],
    [
      "Koka bulgurn enligt paketet. Använd avrunna kokta kikärter och skär aprikoserna i strimlor.",
      "Fräs lök och kryddor i oljan. Tillsätt tomater, vatten, kikärter, aprikoser och salt.",
      "Sjud cirka 15 minuter och servera med bulgurn.",
    ],
  ],
  ["kikart-falafel", "Kikärtsbollar med ris och gurksallad", 35, "Mellanösterninspirerat",
    [
      ["kikärter",500,"g"], ["ris",250,"g"], ["ägg",1,"st"], ["ströbröd",60,"g"],
      ["spiskummin",3,"g"], ["persilja",25,"g"], ["gurka",1,"st"], ["citron",1,"st"],
      ["rapsolja",2,"msk"], ["salt",4,"g"],
    ],
    [
      "Koka riset. Mosa avrunna kokta kikärter grovt med ägg, ströbröd, spiskummin, persilja och salt.",
      "Forma små platta bollar och stek i oljan tills de håller ihop och är genomvarma.",
      "Blanda tärnad gurka med citron och servera med bollarna och riset.",
    ],
  ],
  ["svartbon-chili", "Svartbönschili med majs och ris", 30, "Tex-mex-inspirerat",
    [
      ["svarta bönor",500,"g"], ["majs",200,"g"], ["ris",250,"g"], ["krossade tomater",500,"g"],
      ["paprika",1,"st"], ["gul lök",120,"g"], ["spiskummin",3,"g"], ["chiliflakes",1,"g"],
      ["rapsolja",1,"msk"], ["salt",4,"g"],
    ],
    [
      "Koka riset. Hacka lök och paprika och fräs med olja och kryddor.",
      "Häll i tomaterna och låt sjuda i tio minuter. Tillsätt avrunna kokta bönor, majs och salt.",
      "Koka ihop i ytterligare fem minuter och servera med riset.",
    ],
  ],
  ["tofu-broccoli-wok", "Tofu- och broccolipanna med sesam", 25, "Östasiatiskt inspirerat",
    [
      ["tofu",500,"g"], ["broccoli",450,"g"], ["risnudlar",250,"g"], ["sojasås",0.4,"dl"],
      ["ingefära",20,"g"], ["sesamfrön",20,"g"], ["rapsolja",2,"msk"], ["lime",1,"st"],
    ],
    [
      "Tillaga nudlarna. Torka och tärna tofun samt dela broccolin smått.",
      "Bryn tofun i en del av oljan och lyft ur. Stek broccoli och ingefära i resten av oljan.",
      "Vänd ihop med nudlar och tofu, tillsätt soja och lime och toppa med sesam.",
    ],
  ],
  ["potatis-tortilla", "Spansk potatistortilla med tomat", 35, "Spanskinspirerat",
    [
      ["potatis",730,"g"], ["ägg",7,"st"], ["gul lök",130,"g"], ["tomat",350,"g"],
      ["rapsolja",3,"msk"], ["salt",5,"g"],
    ],
    [
      "Skiva potatis tunt och mjukstek den med lök i olja under lock i cirka 15 minuter.",
      "Vispa äggen med salt. Blanda med potatisen och låt stelna i pannan på låg värme.",
      "Vänd med hjälp av ett fat och stek klart så äggen stannar. Servera med skivad tomat.",
    ],
  ],
  ["zucchiniplattar", "Zucchiniplättar med dillpotatis", 35, "Svensk vardagsmat",
    [
      ["zucchini",620,"g"], ["ägg",3,"st"], ["vetemjöl",90,"g"], ["potatis",750,"g"],
      ["dill",15,"g"], ["rapsolja",2,"msk"], ["salt",5,"g"],
    ],
    [
      "Koka potatisen och vänd den med hackad dill.",
      "Riv zucchinin grovt och krama ur vätskan. Vispa ihop med ägg, mjöl och salt.",
      "Klicka ut smeten i oljad panna och stek små plättar i omgångar tills de satt sig. Servera med dillpotatis.",
    ],
  ],
  ["polenta-svamp", "Krämig polenta med stekta champinjoner", 30, "Italienskinspirerat",
    [
      ["polenta",240,"g"], ["champinjoner",600,"g"], ["vatten",10,"dl"], ["parmesan",75,"g"],
      ["smör",35,"g"], ["vitlök",3,"st"], ["timjan",2,"g"], ["rapsolja",1,"msk"],
      ["salt",5,"g"],
    ],
    [
      "Koka polentan i vatten och hälften av saltet enligt paketet. Vispa mot slutet.",
      "Stek svampen i olja i två omgångar, tillsätt vitlök, resten av saltet och timjan.",
      "Rör smör och parmesan i polentan och lägg svampen ovanpå.",
    ],
  ],
  ["minestrone", "Minestrone med vita bönor och småpasta", 30, "Italienskinspirerat",
    [
      ["vita bönor",320,"g"], ["pasta",180,"g"], ["krossade tomater",400,"g"], ["selleri",150,"g"],
      ["morot",250,"g"], ["gul lök",100,"g"], ["vatten",8,"dl"], ["rapsolja",1,"msk"],
      ["salt",5,"g"], ["oregano",2,"g"],
    ],
    [
      "Tärna lök, morot och selleri och fräs dem i olja med oregano.",
      "Tillsätt tomater, vatten och salt. Sjud tio minuter och häll sedan i pastan.",
      "Koka tills pastan är mjuk och värm de avrunna kokta bönorna i soppan.",
    ],
  ],
  ["ungspizza-gronsaker", "Plåtpizza med paprika och mozzarella", 40, "Italienskinspirerat",
    [
      ["pizzadeg",550,"g"], ["mozzarella",220,"g"], ["krossade tomater",250,"g"], ["paprika",2,"st"],
      ["rödlök",90,"g"], ["oregano",2,"g"], ["salt",3,"g"], ["rapsolja",1,"msk"],
    ],
    [
      "Värm ugnen till 230 °C och kavla ut degen på en plåt.",
      "Blanda tomater med oregano och salt. Bred såsen tunt över degen och lägg på paprika, lök och avrunnen mozzarella.",
      "Ringla över oljan och grädda 15–20 minuter tills bottnen är genomgräddad.",
    ],
  ],
  ["rostad-sotpotatis-linssallad", "Rostad sötpotatis med gröna linser", 35, "Vardagsmiddag",
    [
      ["sötpotatis",800,"g"], ["gröna linser",240,"g"], ["spenat",100,"g"], ["rödlök",110,"g"],
      ["citron",1,"st"], ["rapsolja",2,"msk"], ["senap",15,"g"], ["salt",4,"g"],
    ],
    [
      "Koka linserna tills de är mjuka. Tärna sötpotatisen och rosta med halva oljan samt halva saltet vid 225 °C cirka 25 minuter.",
      "Vispa citron, senap, resten av oljan och saltet. Skiva löken tunt.",
      "Blanda linser, sötpotatis, spenat och rödlök med dressingen.",
    ],
  ],
  ["bakad-feta-gnocchi", "Ugnsbakad fetaost med gnocchi och tomat", 30, "Medelhavsinspirerat",
    [
      ["gnocchi",650,"g"], ["fetaost",180,"g"], ["tomat",600,"g"], ["vitlök",3,"st"],
      ["rapsolja",2,"msk"], ["oregano",2,"g"], ["salt",2,"g"],
    ],
    [
      "Lägg tomater och vitlök i en liten form med fetaosten i mitten. Ringla över olja och tillsätt oregano och salt.",
      "Baka i 225 °C cirka 20 minuter och koka gnocchin under tiden.",
      "Mosa fetaosten och tomaterna till en grov sås och vänd ner gnocchin.",
    ],
  ],
  ["selleri-rotfruktssoppa", "Rotsellerisoppa med äpple och frön", 30, "Svensk vardagsmat",
    [
      ["rotselleri",600,"g"], ["potatis",260,"g"], ["äpple",150,"g"], ["gul lök",110,"g"],
      ["vita bönor",230,"g"], ["vatten",8,"dl"], ["rapsolja",1,"msk"], ["solrosfrön",35,"g"],
      ["salt",5,"g"],
    ],
    [
      "Skala och tärna rotselleri, potatis och äpple. Hacka löken och fräs i olja.",
      "Tillsätt rotfrukter, äpple, vatten och salt och koka tills de är mjuka. Rör i avrunna kokta bönor och koka upp.",
      "Mixa slätt och strö över rostade solrosfrön.",
    ],
  ],
  ["broccoli-quinoa", "Varm quinoasallad med broccoli och ägg", 25, "Vardagsmiddag",
    [
      ["quinoa",260,"g"], ["broccoli",520,"g"], ["ägg",4,"st"], ["morot",220,"g"],
      ["citron",1,"st"], ["rapsolja",2,"msk"], ["salt",4,"g"],
    ],
    [
      "Skölj och koka quinoan enligt paketet. Koka äggen hårda och skala dem.",
      "Ångkoka broccoli och morot i bitar tills de är späda. Vänd med den kokta quinoan.",
      "Vispa olja, citron och salt och häll över. Servera med halverade ägg.",
    ],
  ],
  ["svartbon-quesadilla", "Quesadillas med svarta bönor och ost", 25, "Tex-mex-inspirerat",
    [
      ["svarta bönor",420,"g"], ["tortillabröd",8,"st"], ["riven ost",170,"g"], ["paprika",1,"st"],
      ["majs",150,"g"], ["spiskummin",3,"g"], ["rapsolja",1,"msk"],
    ],
    [
      "Mosa avrunna kokta bönor lätt. Finhacka paprikan och blanda med bönor, majs, ost och spiskummin.",
      "Fördela blandningen på bröden och vik dem dubbla.",
      "Stek i lite olja i omgångar på medelvärme tills osten smält och ytan blivit frasig.",
    ],
  ],
  ["rostad-kal-linsbolognese", "Linsbolognese med spaghetti och rostad blomkål", 35, "Italienskinspirerat",
    [
      ["röda linser",190,"g"], ["pasta",330,"g"], ["blomkål",450,"g"], ["krossade tomater",500,"g"],
      ["gul lök",110,"g"], ["vatten",4,"dl"], ["vitlök",2,"st"], ["rapsolja",2,"msk"],
      ["oregano",2,"g"], ["salt",5,"g"],
    ],
    [
      "Rosta blomkålsbuketter med halva oljan i 225 °C cirka 20 minuter. Koka pastan.",
      "Fräs hackad lök och vitlök i resten av oljan. Tillsätt sköljda linser, vatten, tomater, oregano och salt.",
      "Sjud cirka 20 minuter tills linserna är mjuka. Servera till pastan med blomkålen.",
    ],
  ],
  ["matvete-rostade-rotfrukter", "Matvetepanna med palsternacka och äpple", 35, "Svensk vardagsmat",
    [
      ["matvete",280,"g"], ["palsternacka",400,"g"], ["morot",250,"g"], ["äpple",180,"g"],
      ["rödlök",120,"g"], ["solrosfrön",55,"g"], ["rapsolja",2,"msk"], ["timjan",2,"g"],
      ["salt",4,"g"],
    ],
    [
      "Koka matvetet enligt förpackningen. Tärna palsternacka och morot och rosta med olja, salt och timjan vid 225 °C.",
      "Lägg in klyftad rödlök och äpple när ungefär åtta minuter återstår av den cirka 25 minuter långa rostningen.",
      "Blanda de varma grönsakerna med matvetet och toppa med torrrostade solrosfrön.",
    ],
  ],
  ["fylld-paprika", "Paprikor fyllda med tomatris och fetaost", 40, "Balkanskinspirerat",
    [
      ["paprika",4,"st"], ["ris",230,"g"], ["fetaost",160,"g"], ["krossade tomater",330,"g"],
      ["gul lök",120,"g"], ["rapsolja",1,"msk"], ["oregano",2,"g"], ["salt",3,"g"],
    ],
    [
      "Koka riset. Halvera och kärna ur paprikorna och förbaka dem i 225 °C i tio minuter.",
      "Fräs löken i olja. Blanda ris, tomater, oregano, salt och smulad fetaost med löken.",
      "Lägg fyllningen i halvorna och baka i cirka 15 minuter tills paprikorna är mjuka.",
    ],
  ],
  ["agg-cocotte", "Ugnsägg med spenat och gratinerat bröd", 25, "Franskinspirerat",
    [
      ["ägg",8,"st"], ["spenat",280,"g"], ["matlagningsgrädde",1.5,"dl"], ["smör",25,"g"],
      ["riven ost",65,"g"], ["surdegsbröd",220,"g"], ["salt",3,"g"],
    ],
    [
      "Fräs spenaten i lite av smöret och låt vätskan ånga bort. Smörj fyra portionsformar med resten.",
      "Fördela spenat och grädde i formarna. Knäck två ägg i varje, salta, strö över ost och baka vid 200 °C tills äggen stannat.",
      "Rosta brödet i ugnen under de sista fem minuterna och servera till.",
    ],
  ],
  ["sotpotatis-bonburgare", "Sötpotatisburgare med vita bönor", 40, "Vardagsmiddag",
    [
      ["sötpotatis",600,"g"], ["vita bönor",320,"g"], ["havregryn",70,"g"], ["hamburgerbröd",4,"st"],
      ["sallad",90,"g"], ["tomat",260,"g"], ["rapsolja",2,"msk"], ["paprikapulver",3,"g"],
      ["salt",4,"g"],
    ],
    [
      "Skala, tärna och koka sötpotatisen mjuk. Häll av noggrant och mosa med avrunna kokta bönor, havregryn och kryddor.",
      "Låt smeten stå i fem minuter, forma fyra biffar och stek i oljan tills de får yta och håller ihop.",
      "Servera i varma hamburgerbröd med skivad tomat och sallad.",
    ],
  ],
  ["persisk-rispanna", "Kryddat ris med linser och stekt lök", 35, "Persiskt inspirerat",
    [
      ["ris",270,"g"], ["gröna linser",170,"g"], ["gul lök",230,"g"], ["morot",240,"g"],
      ["russin",50,"g"], ["rapsolja",2,"msk"], ["kanel",2,"g"], ["salt",4,"g"],
    ],
    [
      "Koka riset och linserna i separata kastruller. Skiva löken tunt och riv moroten grovt.",
      "Stek löken gyllene i oljan. Tillsätt morot, kanel och russin och fräs ett par minuter.",
      "Vänd ner ris och väl avrunna linser, salta och låt allt bli varmt innan servering.",
    ],
  ],
  ["agg-och-majsbiffar", "Majs- och äggbiffar med vitkål", 30, "Vardagsmiddag",
    [
      ["majs",500,"g"], ["ägg",4,"st"], ["majsmjöl",95,"g"], ["vitkål",320,"g"],
      ["morot",220,"g"], ["citron",1,"st"], ["rapsolja",2,"msk"], ["salt",5,"g"],
    ],
    [
      "Mixa hälften av den avrunna majsen med äggen. Rör ner resten av majsen, majsmjöl och det mesta av saltet.",
      "Klicka ut smeten i oljad panna och stek på båda sidor tills biffarna håller ihop och äggen stannat.",
      "Strimla kålen, riv moroten och blanda med citron och resten av saltet. Servera salladen till biffarna.",
    ],
  ],
  ["sotpotatis-och-broccolisoppa", "Sötpotatissoppa med lime och jordnötter", 30, "Vardagsmiddag",
    [
      ["sötpotatis",800,"g"], ["broccoli",300,"g"], ["jordnötter",65,"g"], ["gul lök",100,"g"],
      ["vatten",8,"dl"], ["lime",1,"st"], ["rapsolja",1,"msk"], ["salt",5,"g"],
    ],
    [
      "Fräs hackad lök och små sötpotatistärningar i oljan. Tillsätt vatten och salt och koka tills sötpotatisen är mjuk.",
      "Lägg i broccoli i små buketter och koka några minuter. Mixa hälften av soppan och blanda tillbaka.",
      "Pressa över lime och toppa med grovhackade jordnötter.",
    ],
  ],
  ["gronkal-och-svamp-potatisplatt", "Potatisrösti med grönkål och svamp", 30, "Schweiziskinspirerat",
    [
      ["potatis",900,"g"], ["champinjoner",380,"g"], ["grönkål",120,"g"], ["gul lök",90,"g"],
      ["rapsolja",3,"msk"], ["salt",5,"g"],
    ],
    [
      "Riv potatisen och pressa ur vätskan i en ren kökshandduk. Krydda med det mesta av saltet.",
      "Pressa ihop potatisen till fyra tunna röstier och stek på medelvärme i större delen av oljan tills de är frasiga utanpå och mjuka inuti.",
      "Fräs skivad svamp, lök och strimlad grönkål med resten av oljan och saltet och lägg ovanpå röstin.",
    ],
  ],
  ["paprikasoppa-linser", "Rostad paprikasoppa med röda linser", 35, "Vardagsmiddag",
    [
      ["paprika",4,"st"], ["röda linser",210,"g"], ["gul lök",120,"g"], ["vatten",9,"dl"],
      ["vitlök",3,"st"], ["rapsolja",2,"msk"], ["paprikapulver",3,"g"], ["salt",5,"g"],
    ],
    [
      "Halvera paprikorna och ta bort kärnhusen. Rosta dem med hälften av oljan i 235 °C cirka 20 minuter.",
      "Fräs lök och vitlök i resten av oljan. Rör ner sköljda linser, paprikapulver, vatten och salt och koka tills linserna är mjuka.",
      "Lägg i den rostade paprikan och mixa soppan slät. Värm upp igen före servering.",
    ],
  ],
  ["agg-biryani", "Kryddris med kokt ägg och ärtor", 30, "Indiskinspirerat",
    [
      ["ris",310,"g"], ["ägg",6,"st"], ["gröna ärtor",250,"g"], ["gul lök",150,"g"],
      ["ingefära",20,"g"], ["gurkmeja",3,"g"], ["spiskummin",2,"g"], ["vatten",5,"dl"],
      ["rapsolja",1,"msk"], ["salt",4,"g"],
    ],
    [
      "Koka äggen hårda. Fräs hackad lök och ingefära i oljan med gurkmeja och spiskummin.",
      "Rör ner sköljt ris, vatten och salt och koka under lock tills riset är mjukt. Vänd i ärtorna sista minuterna.",
      "Skala och halvera äggen och lägg dem över riset.",
    ],
  ],
]

const pork:Draft[] = [
  ["flaskkotlett-appelsky", "Fläskkotlett med äpple och löksky", 30, "Svensk husmanskost",
    [
      ["fläskkotlett",600,"g"], ["potatis",800,"g"], ["äpple",180,"g"], ["gul lök",130,"g"],
      ["vatten",1.5,"dl"], ["timjan",2,"g"], ["rapsolja",1,"msk"], ["salt",5,"g"],
    ],
    [
      "Koka potatisen. Salta kotletterna med hälften av saltet och bryn dem i oljan.",
      "Ta upp köttet, stek lök och äpple i klyftor, tillsätt vatten, timjan och resten av saltet.",
      "Lägg tillbaka kotletterna och stek klart till cirka 70 °C. Servera med potatis och sky.",
    ],
  ],
  ["flaskfile-senap", "Fläskfilé med senapssås och ärtor", 30, "Franskinspirerat",
    [
      ["fläskfilé",550,"g"], ["dijonsenap",25,"g"], ["matlagningsgrädde",3,"dl"], ["gröna ärtor",250,"g"],
      ["potatis",750,"g"], ["rapsolja",1,"msk"], ["salt",4,"g"],
    ],
    [
      "Koka potatis och värm ärtorna separat. Skiva filén i medaljonger.",
      "Bryn köttet i oljan. Häll i grädde, senap och salt och sjud tills köttet når cirka 70 °C.",
      "Servera medaljongerna med såsen, potatisen och ärtorna.",
    ],
  ],
  ["flaskfars-larb", "Larb med fläskfärs, lime och ris", 25, "Laosinspirerat",
    [
      ["fläskfärs",500,"g"], ["ris",295,"g"], ["rödlök",90,"g"], ["lime",2,"st"],
      ["sallad",160,"g"], ["gurka",1,"st"], ["koriander",15,"g"], ["chiliflakes",1,"g"],
      ["rapsolja",1,"msk"], ["salt",4,"g"],
    ],
    [
      "Rosta 25 g av riset i torr panna, mortla grovt och koka resten.",
      "Stek färsen smulig och genomstekt i oljan. Rör ner rostat ris, salt, lime, rödlök, chili och hackad koriander.",
      "Servera färsen med kokt ris, salladsblad och skivad gurka.",
    ],
  ],
  ["flask-katsu", "Pankopanerad fläskkotlett med kålsallad", 35, "Japanskinspirerat",
    [
      ["fläskkotlett",550,"g"], ["panko",80,"g"], ["vetemjöl",35,"g"], ["ägg",2,"st"],
      ["vitkål",460,"g"], ["ris",250,"g"], ["vinäger",1,"msk"], ["rapsolja",4,"msk"],
      ["salt",5,"g"],
    ],
    [
      "Koka riset. Strimla kålen tunt och massera den med vinäger och lite av saltet.",
      "Banka köttet tunt. Vänd det i mjöl, uppvispat ägg och panko och salta med resten.",
      "Stek i oljan tills paneringen är gyllene och innertemperaturen cirka 70 °C. Servera med kål och ris.",
    ],
  ],
  ["flask-teriyaki", "Fläskstrimlor i teriyakisås", 25, "Japanskinspirerat",
    [
      ["fläskytterfilé",520,"g"], ["ris",255,"g"], ["broccoli",470,"g"], ["sojasås",0.6,"dl"],
      ["honung",35,"g"], ["ingefära",20,"g"], ["rapsolja",1,"msk"],
    ],
    [
      "Koka riset och ångkoka broccolibuketterna separat.",
      "Stek tunna köttstrimlor i oljan tills de är genomstekta.",
      "Koka ihop soja, honung och riven ingefära någon minut med köttet. Servera med ris och broccoli.",
    ],
  ],
  ["skinkgratinerad-potatis", "Potatis- och skinkgratäng med purjolök", 55, "Svensk husmanskost",
    [
      ["skinka",320,"g"], ["potatis",900,"g"], ["purjolök",200,"g"], ["matlagningsgrädde",3,"dl"],
      ["riven ost",100,"g"], ["salt",4,"g"],
    ],
    [
      "Skiva potatis och purjo tunt. Strimla skinkan.",
      "Sjud potatisen i grädde och salt tio minuter och vänd ner skinka och purjolök.",
      "Lägg i en ugnsform, toppa med ost och baka vid 210 °C cirka 30 minuter tills potatisen är mjuk.",
    ],
  ],
  ["flaskkarre-pita", "Spiskumminkryddad fläskkarré i pitabröd", 30, "Medelhavsinspirerat",
    [
      ["fläskkarré",520,"g"], ["pitabröd",4,"st"], ["gurka",1,"st"], ["naturell yoghurt",2,"dl"],
      ["tomat",350,"g"], ["spiskummin",3,"g"], ["rapsolja",1,"msk"], ["salt",4,"g"],
    ],
    [
      "Skär karrén i tunna strimlor. Blanda med spiskummin och salt och stek i oljan tills köttet är genomstekt.",
      "Skiva gurka och tomat. Värm pitabröden.",
      "Fyll bröden med kött, grönsaker och yoghurt. Packa brödet separat till matlåda.",
    ],
  ],
  ["korv-och-polenta", "Chorizo med polenta och rostade grönsaker", 35, "Medelhavsinspirerat",
    [
      ["chorizo",420,"g"], ["polenta",240,"g"], ["vatten",10,"dl"], ["zucchini",450,"g"],
      ["paprika",2,"st"], ["rapsolja",1,"msk"], ["salt",5,"g"],
    ],
    [
      "Tärna zucchini och paprika. Rosta med olja och hälften av saltet vid 225 °C cirka 20 minuter.",
      "Koka polentan enligt förpackningen i vattnet och resterande salt.",
      "Skiva och stek korven ordentligt. Servera med polenta och de rostade grönsakerna.",
    ],
  ],
  ["ugnspannkaka-bacon", "Ugnspannkaka med bacon och morotssallad", 40, "Svensk husmanskost",
    [
      ["bacon",270,"g"], ["mjölk",7,"dl"], ["vetemjöl",210,"g"], ["ägg",4,"st"],
      ["morot",350,"g"], ["vinäger",1,"msk"], ["rapsolja",1,"msk"], ["salt",3,"g"],
    ],
    [
      "Skär baconet i bitar och förstek det i en ugnsfast form vid 225 °C i cirka åtta minuter.",
      "Vispa mjöl med hälften av mjölken, tillsätt resten, äggen och salt. Häll över baconet.",
      "Grädda tills pannkakan fått färg och stannat, cirka 25 minuter. Servera med rivna morötter blandade med olja och vinäger.",
    ],
  ],
  ["flask-sursot-panna", "Sötsur fläskpanna med ananas", 30, "Östasiatiskt inspirerat",
    [
      ["fläskytterfilé",480,"g"], ["ananas",280,"g"], ["paprika",2,"st"], ["ris",260,"g"],
      ["krossade tomater",250,"g"], ["vinäger",2,"msk"], ["honung",25,"g"], ["rapsolja",1,"msk"],
      ["salt",3,"g"],
    ],
    [
      "Koka riset och tärna avrunnen ananas och paprika. Strimla köttet.",
      "Bryn köttet i oljan. Tillsätt paprika, tomater, vinäger, honung och salt.",
      "Låt sjuda tills köttet är klart, rör i ananas och servera med ris.",
    ],
  ],
  ["skinka-mustig-bonpanna", "Vit bönpanna med rökt skinka och grönkål", 25, "Vardagsmiddag",
    [
      ["skinka",330,"g"], ["vita bönor",530,"g"], ["grönkål",150,"g"], ["krossade tomater",450,"g"],
      ["gul lök",110,"g"], ["paprikapulver",3,"g"], ["rapsolja",1,"msk"], ["salt",3,"g"],
    ],
    [
      "Fräs lök och strimlad skinka i oljan med paprikapulver.",
      "Rör i tomaterna och låt sjuda i tio minuter. Skölj och låt de kokta bönorna rinna av.",
      "Rör ner bönor, strimlad grönkål och salt. Sjud tills kålen mjuknat.",
    ],
  ],
  ["flaskfars-dillfrikadeller", "Dillfrikadeller med ris och morot", 35, "Svensk husmanskost",
    [
      ["fläskfärs",500,"g"], ["ägg",1,"st"], ["ströbröd",30,"g"], ["dill",20,"g"],
      ["ris",255,"g"], ["morot",350,"g"], ["vatten",6,"dl"], ["matlagningsgrädde",2,"dl"],
      ["salt",5,"g"],
    ],
    [
      "Koka riset separat. Blanda färs, ägg, ströbröd, hälften av dillen och saltet. Rulla små frikadeller.",
      "Koka upp vatten med tunt skivad morot och resten av saltet. Sjud frikadellerna tills de är genomkokta.",
      "Ta av lite kokspad, tillsätt grädden och resten av dillen och koka upp. Servera med ris.",
    ],
  ],
  ["korv-och-linsgryta", "Chorizogryta med linser och grönkål", 35, "Spanskinspirerat",
    [
      ["chorizo",330,"g"], ["gröna linser",230,"g"], ["grönkål",160,"g"], ["krossade tomater",420,"g"],
      ["gul lök",120,"g"], ["vatten",6,"dl"], ["rapsolja",1,"msk"], ["paprikapulver",3,"g"],
      ["salt",4,"g"],
    ],
    [
      "Skiva korven och stek den ordentligt i oljan med löken.",
      "Rör i sköljda linser, tomater, vatten, paprikapulver och salt och sjud tills linserna är mjuka, cirka 25 minuter.",
      "Strimla grönkålen och låt den koka med sista fem minuterna.",
    ],
  ],
]

const beef:Draft[] = [
  ["kottbullar-brunsas", "Köttbullar med brunsås och kokt potatis", 40, "Svensk husmanskost",
    [
      ["blandfärs",500,"g"], ["potatis",800,"g"], ["ägg",1,"st"], ["ströbröd",35,"g"],
      ["gul lök",100,"g"], ["smör",35,"g"], ["matlagningsgrädde",2,"dl"], ["vatten",1.5,"dl"],
      ["sojasås",1,"msk"], ["salt",4,"g"],
    ],
    [
      "Koka potatisen. Riv löken och blanda med färs, ägg, ströbröd och salt. Rulla små bullar.",
      "Stek bullarna genomstekta i smör, i två omgångar vid behov. Lägg dem åt sidan.",
      "Koka ihop grädde, vatten och soja i pannan. Lägg tillbaka köttbullarna och servera med potatisen.",
    ],
  ],
  ["shepherd-kottfarspaj", "Köttfärspaj med potatistäcke", 45, "Brittiskinspirerat",
    [
      ["nötfärs",460,"g"], ["potatis",900,"g"], ["morot",200,"g"], ["gröna ärtor",210,"g"],
      ["krossade tomater",350,"g"], ["gul lök",110,"g"], ["smör",35,"g"], ["mjölk",1.5,"dl"],
      ["rapsolja",1,"msk"], ["salt",5,"g"],
    ],
    [
      "Koka potatisen och mosa med mjölk och smör. Blanda i hälften av saltet.",
      "Bryn färs, lök och finhackad morot i oljan. Tillsätt tomater, ärtor och resten av saltet och koka till en tjock röra.",
      "Lägg röran i en form, bred över moset och gratinera i 225 °C i cirka 15 minuter.",
    ],
  ],
  ["moussaka-aubergine", "Moussaka med aubergine och nötfärs", 60, "Grekiskinspirerat",
    [
      ["nötfärs",460,"g"], ["aubergine",650,"g"], ["potatis",550,"g"], ["krossade tomater",420,"g"],
      ["gul lök",120,"g"], ["mjölk",4,"dl"], ["vetemjöl",32,"g"], ["smör",32,"g"],
      ["rapsolja",2,"msk"], ["kanel",2,"g"], ["salt",5,"g"],
    ],
    [
      "Skiva potatis och aubergine, vänd med olja och baka på plåt vid 225 °C cirka 20 minuter.",
      "Stek hackad lök och färs, tillsätt kanel, tomater och hälften av saltet. Låt puttra. Vispa ihop en vit sås av smör, mjöl, mjölk och resten av saltet i en annan kastrull.",
      "Varva grönsaker och färssås i en form, bred över vit sås och baka tills allt är mjukt och gratängen fått färg.",
    ],
  ],
  ["kottfars-paprikagulasch", "Snabb gulaschsoppa med nötfärs", 35, "Ungerskinspirerat",
    [
      ["nötfärs",410,"g"], ["potatis",570,"g"], ["paprika",2,"st"], ["gul lök",120,"g"],
      ["krossade tomater",400,"g"], ["vatten",6,"dl"], ["paprikapulver",7,"g"], ["rapsolja",1,"msk"],
      ["salt",5,"g"],
    ],
    [
      "Bryn hackad lök och färs i oljan och rör ner paprikapulvret.",
      "Tillsätt potatistärningar, paprika, tomater, vatten och salt.",
      "Sjud cirka 20 minuter tills potatisen är mjuk och färsen genomkokt.",
    ],
  ],
  ["lovbiff-svampgryta", "Lövbiffstroganoff med champinjoner", 30, "Östeuropeiskt inspirerat",
    [
      ["lövbiff",480,"g"], ["champinjoner",300,"g"], ["ris",260,"g"], ["gul lök",120,"g"],
      ["crème fraîche",200,"g"], ["dijonsenap",20,"g"], ["vatten",1,"dl"], ["rapsolja",1,"msk"],
      ["salt",4,"g"],
    ],
    [
      "Koka riset. Skiva svamp och lök och stek dem i lite av oljan, lägg åt sidan.",
      "Bryn lövbiffen hastigt i resten av oljan. Lägg tillbaka svamp och lök.",
      "Rör i crème fraîche, senap, vatten och salt och värm ihop varsamt. Servera över riset.",
    ],
  ],
  ["notfars-kofta", "Nötfärskofta med bulgur och örtyoghurt", 35, "Mellanösterninspirerat",
    [
      ["nötfärs",500,"g"], ["bulgur",260,"g"], ["naturell yoghurt",2,"dl"], ["persilja",30,"g"],
      ["gul lök",90,"g"], ["spiskummin",3,"g"], ["gurka",1,"st"], ["rapsolja",1,"msk"],
      ["salt",5,"g"],
    ],
    [
      "Koka bulgurn. Riv och krama ur löken och blanda med färs, spiskummin, hälften av saltet och hälften av persiljan.",
      "Forma avlånga biffar och stek i oljan tills de är genomstekta.",
      "Blanda yoghurt med resterande persilja och salt. Servera till biffar, bulgur och gurka.",
    ],
  ],
  ["lasagne-spenat", "Lasagne med nötfärs och spenat", 60, "Italienskinspirerat",
    [
      ["nötfärs",430,"g"], ["lasagneplattor",230,"g"], ["spenat",180,"g"], ["krossade tomater",580,"g"],
      ["gul lök",130,"g"], ["mjölk",6,"dl"], ["smör",40,"g"], ["vetemjöl",40,"g"],
      ["riven ost",110,"g"], ["rapsolja",1,"msk"], ["salt",6,"g"],
    ],
    [
      "Bryn lök och färs i oljan. Rör i tomater, spenat och halva saltet och låt puttra.",
      "Gör vit sås av smör, mjöl och mjölk. Tillsätt resten av saltet och hälften av osten.",
      "Varva färssås, plattor och vit sås, avsluta med ost. Grädda i 200 °C cirka 35 minuter tills plattorna är mjuka.",
    ],
  ],
  ["hamburgare-potatis", "Hemgjorda hamburgare med potatisklyftor", 35, "Amerikanskinspirerat",
    [
      ["nötfärs",500,"g"], ["potatis",800,"g"], ["hamburgerbröd",4,"st"], ["sallad",90,"g"],
      ["tomat",280,"g"], ["rödlök",90,"g"], ["rapsolja",2,"msk"], ["salt",5,"g"],
    ],
    [
      "Skär potatisen i klyftor och rosta i 225 °C med hälften av oljan och saltet cirka 25 minuter.",
      "Forma färsen till fyra biffar. Salta och stek genomstekta i resten av oljan.",
      "Värm bröden och fyll hamburgarna med sallad, tomat och rödlök. Servera med klyftpotatis.",
    ],
  ],
  ["notfars-koreansk-risbowl", "Koreanskinspirerad nötfärsbowl med morot", 25, "Koreanskinspirerat",
    [
      ["nötfärs",470,"g"], ["ris",260,"g"], ["morot",280,"g"], ["gurka",1,"st"],
      ["sojasås",0.5,"dl"], ["honung",25,"g"], ["ingefära",20,"g"], ["sesamfrön",16,"g"],
      ["rapsolja",1,"msk"],
    ],
    [
      "Koka riset och strimla morot och gurka.",
      "Stek färsen smulig och genomstekt i oljan. Rör ner riven ingefära, soja och honung och låt koka in.",
      "Lägg upp ris, färs och grönsaker. Strö över sesamfrön.",
    ],
  ],
  ["notfars-chili", "Chili con carne med kidneybönor", 35, "Tex-mex-inspirerat",
    [
      ["nötfärs",410,"g"], ["kidneybönor",350,"g"], ["krossade tomater",500,"g"], ["ris",240,"g"],
      ["gul lök",120,"g"], ["paprika",1,"st"], ["spiskummin",4,"g"], ["chiliflakes",1,"g"],
      ["rapsolja",1,"msk"], ["salt",4,"g"],
    ],
    [
      "Koka riset. Fräs hackad lök och paprika med färs och kryddor i oljan.",
      "Rör i tomater och salt, låt puttra cirka 15 minuter.",
      "Tillsätt de avrunna kokta bönorna och värm igenom. Servera med ris.",
    ],
  ],
  ["biff-broccoli-svartpeppar", "Lövbiff med broccoli och svartpeppar", 25, "Östasiatiskt inspirerat",
    [
      ["lövbiff",460,"g"], ["broccoli",500,"g"], ["ris",260,"g"], ["sojasås",0.5,"dl"],
      ["vitlök",3,"st"], ["svartpeppar",3,"g"], ["rapsolja",2,"msk"],
    ],
    [
      "Koka riset. Dela broccolin smått och strimla lövbiffen tvärs över fibrerna.",
      "Stek broccoli och vitlök i hälften av oljan, lyft upp dem och bryn lövbiffen snabbt i resten.",
      "Vänd ihop med soja och svartpeppar och servera över riset.",
    ],
  ],
  ["kottfarslimpa-rotmos", "Köttfärslimpa med rotmos", 55, "Svensk husmanskost",
    [
      ["blandfärs",550,"g"], ["ägg",1,"st"], ["gul lök",100,"g"], ["ströbröd",45,"g"],
      ["potatis",500,"g"], ["kålrot",550,"g"], ["morot",220,"g"], ["smör",35,"g"],
      ["salt",6,"g"],
    ],
    [
      "Blanda färs med ägg, riven lök, ströbröd och hälften av saltet. Forma en limpa och baka vid 200 °C cirka 35 minuter, till 72 °C.",
      "Tärna kålrot och morot och koka dem nästan mjuka. Lägg i potatisen och koka klart.",
      "Häll av och mosa rotfrukterna med smöret och resten av saltet. Servera till limpan.",
    ],
  ],
]

const fish:Draft[] = [
  ["torsk-tomat-oliver", "Tomatbakad torsk med oliver", 35, "Medelhavsinspirerat",
    [
      ["torskfilé",570,"g"], ["krossade tomater",420,"g"], ["oliver",75,"g"], ["vitlök",3,"st"],
      ["potatis",800,"g"], ["rapsolja",1,"msk"], ["oregano",2,"g"], ["salt",4,"g"],
    ],
    [
      "Koka potatisen. Fräs vitlöken i oljan och sjud den med tomater, oregano och hälften av saltet i fem minuter.",
      "Häll såsen i en form. Lägg på torsken med oliver och resten av saltet.",
      "Baka i 200 °C tills fisken delar sig i skivor och når 63 °C. Servera med potatis.",
    ],
  ],
  ["fiskgratang-dill", "Sejgratäng med dill och potatismos", 45, "Svensk husmanskost",
    [
      ["sejfilé",550,"g"], ["potatis",850,"g"], ["mjölk",2,"dl"], ["smör",30,"g"],
      ["matlagningsgrädde",2.5,"dl"], ["dill",20,"g"], ["gröna ärtor",220,"g"], ["salt",5,"g"],
    ],
    [
      "Koka potatisen och mosa med mjölk, smör och hälften av saltet.",
      "Lägg sej, grädde, dill och resten av saltet i en form. Klicka moset runt om.",
      "Grädda i 225 °C tills fisken är genomlagad, cirka 20 minuter. Koka ärtorna och servera till.",
    ],
  ],
  ["lax-teriyaki", "Ugnslax med teriyaki och ris", 30, "Japanskinspirerat",
    [
      ["laxfilé",540,"g"], ["ris",250,"g"], ["broccoli",420,"g"], ["sojasås",0.5,"dl"],
      ["honung",30,"g"], ["ingefära",18,"g"], ["rapsolja",1,"msk"],
    ],
    [
      "Koka riset. Blanda soja, honung och ingefära i en kastrull och koka upp.",
      "Lägg laxen i en oljad form, pensla med såsen och baka vid 200 °C tills den är genomlagad.",
      "Ångkoka broccolin under tiden och servera laxen med riset, broccolin och den återstående uppkokta såsen.",
    ],
  ],
  ["torsk-fisktacos", "Fisksnitslar i tacos med kålsallad", 30, "Mexikanskinspirerat",
    [
      ["torskfilé",520,"g"], ["tortillabröd",8,"st"], ["vitkål",380,"g"], ["lime",2,"st"],
      ["vetemjöl",40,"g"], ["ägg",2,"st"], ["panko",65,"g"], ["rapsolja",3,"msk"],
      ["salt",4,"g"],
    ],
    [
      "Strimla kålen och blanda med hälften av limen och en del av saltet.",
      "Skär fisken i stavar och vänd dem i mjöl, uppvispat ägg och panko. Stek i oljan tills fisken genomlagats.",
      "Värm bröden och servera fisken med kålen, resten av saltet och limeklyftor.",
    ],
  ],
  ["torsk-fisksoppa", "Fisksoppa med torsk, potatis och dill", 30, "Svensk husmanskost",
    [
      ["torskfilé",500,"g"], ["potatis",560,"g"], ["purjolök",180,"g"], ["morot",260,"g"],
      ["vatten",8,"dl"], ["matlagningsgrädde",2,"dl"], ["dill",20,"g"], ["rapsolja",1,"msk"],
      ["salt",5,"g"],
    ],
    [
      "Fräs skivad purjo i oljan och tillsätt tärnad potatis och morot. Häll i vatten och salt och koka tills rotfrukterna nästan är mjuka.",
      "Lägg i grädde och fisk i bitar och sjud försiktigt tills fisken är genomlagad.",
      "Rör i hackad dill före servering.",
    ],
  ],
  ["makrill-potatissallad", "Varm potatissallad med makrill och senap", 25, "Svensk vardagsmat",
    [
      ["makrill",420,"g"], ["potatis",850,"g"], ["gröna ärtor",230,"g"], ["rödlök",100,"g"],
      ["dijonsenap",22,"g"], ["vinäger",1,"msk"], ["rapsolja",2,"msk"], ["salt",3,"g"],
    ],
    [
      "Koka potatisen i bitar och tillsätt ärtorna under sista två minuterna.",
      "Vispa olja, vinäger, senap och salt. Vänd ihop med potatisen och fint skivad rödlök.",
      "Fördela avrunnen konserverad makrill över salladen.",
    ],
  ],
  ["sardin-pasta", "Sardinpasta med tomat och persilja", 25, "Medelhavsinspirerat",
    [
      ["sardiner",300,"g"], ["pasta",350,"g"], ["krossade tomater",500,"g"], ["vitlök",3,"st"],
      ["persilja",20,"g"], ["rapsolja",1,"msk"], ["chiliflakes",1,"g"], ["salt",3,"g"],
    ],
    [
      "Koka pastan. Fräs finhackad vitlök och chili i oljan.",
      "Rör i tomater och salt. Låt sjuda tio minuter, tillsätt de avrunna konserverade sardinerna och dela dem grovt.",
      "Blanda såsen med pastan och hackad persilja.",
    ],
  ],
  ["lax-potatis-biffar", "Laxbiffar med potatis och örtsås", 35, "Svensk husmanskost",
    [
      ["laxfilé",430,"g"], ["potatis",820,"g"], ["ägg",1,"st"], ["ströbröd",50,"g"],
      ["naturell yoghurt",2,"dl"], ["dill",16,"g"], ["citron",1,"st"], ["rapsolja",2,"msk"],
      ["salt",4,"g"],
    ],
    [
      "Koka potatisen. Mosa ungefär en fjärdedel av den och blanda med finhackad lax, ägg och ströbröd samt hälften av saltet.",
      "Forma biffar och stek i oljan tills fisken är genomlagad och biffarna håller ihop.",
      "Blanda yoghurt med citron, dill och resten av saltet. Servera med de kokta potatisarna.",
    ],
  ],
  ["torsk-smorsky-rodbetor", "Stekt torsk med brynt smör och rödbetor", 40, "Svensk husmanskost",
    [
      ["torskfilé",550,"g"], ["rödbeta",420,"g"], ["potatis",730,"g"], ["smör",55,"g"],
      ["citron",1,"st"], ["rapsolja",1,"msk"], ["salt",4,"g"],
    ],
    [
      "Koka rödbetor i mindre klyftor tills de är mjuka och koka potatisen i en separat kastrull.",
      "Torka fisken torr, salta och stek i oljan tills fisken delar sig i skivor.",
      "Bryn smöret tills det luktar nötigt, dra av det från värmen och pressa i citron. Servera torsk och rotfrukter med smöret.",
    ],
  ],
]

const seafood:Draft[] = [
  ["rakrisotto", "Citronrisotto med räkor och ärtor", 35, "Italienskinspirerat",
    [
      ["räkor",400,"g"], ["risottoris",300,"g"], ["gröna ärtor",200,"g"], ["gul lök",110,"g"],
      ["vatten",10,"dl"], ["citron",1,"st"], ["smör",35,"g"], ["parmesan",65,"g"],
      ["salt",4,"g"],
    ],
    [
      "Fräs lök i smör och rör i riset. Tillsätt hett saltat vatten en slev i taget och rör tills riset är krämigt och mjukt.",
      "Rör i ärtorna mot slutet. Ta av värmen och blanda i parmesan och citronsaft.",
      "Vänd ner tinade skalade kokta räkor precis före servering. Kyl matlådor snabbt.",
    ],
  ],
  ["rakcurry-kokos", "Räkor i kokos- och limecurry", 25, "Thailändskt inspirerat",
    [
      ["räkor",420,"g"], ["kokosmjölk",4,"dl"], ["ris",260,"g"], ["paprika",2,"st"],
      ["spenat",120,"g"], ["röd currypasta",22,"g"], ["lime",1,"st"], ["rapsolja",1,"msk"],
    ],
    [
      "Koka riset. Fräs strimlad paprika och currypasta i oljan.",
      "Tillsätt kokosmjölk och sjud fem minuter. Rör ner spenaten och pressa i lime.",
      "Vänd i tinade skalade kokta räkor på slutet, värm kort och servera med riset.",
    ],
  ],
  ["raknudelsallad", "Nudelsallad med räkor, lime och gurka", 25, "Sydostasiatiskt inspirerat",
    [
      ["räkor",430,"g"], ["risnudlar",270,"g"], ["gurka",1,"st"], ["morot",250,"g"],
      ["lime",2,"st"], ["sojasås",0.4,"dl"], ["sesamfrön",16,"g"], ["rapsolja",1,"msk"],
    ],
    [
      "Tillaga nudlarna enligt förpackningen, kyl snabbt med kallt vatten och låt rinna av.",
      "Strimla gurka och morot. Vispa ihop lime, soja och olja och blanda med nudlar och grönsaker.",
      "Vänd i tinade skalade kokta räkor och toppa med sesam. Förvara matlådan kall.",
    ],
  ],
]

const sections:[Recipe['category'],Draft[]][]=[
  ['Kyckling',chicken],['Vegetariskt',vegetable],['Fläsk',pork],['Nöt',beef],['Fisk',fish],['Skaldjur',seafood],
]

export const expandedRecipes:CatalogEntry[]=sections.flatMap(([category,drafts])=>
  drafts.map(([id,name,minutes,style,ingredients,steps])=>({
    id,dishGroup:id,version:1,source:'eget',sourceRevision:'egen-katalog-v1.1-2026-12-12',
    reviewedAt:'2026-12-12',status:'approved',image:category==='Fisk'||category==='Skaldjur'?'none':'local-category',
    note:'Eget recept för Matvalet. Mängder, steg, pris, allergener och rättgrupp är redaktionellt granskade. Ingen provlagning dokumenterad.',
    recipe:{
      name,description:style+' · middag och matlåda.',minutes,portions:4,category,tags:[style,'Vardagsmiddag'],lunchbox:true,
      ingredients:ingredients.map(([name,amount,unit])=>({name,amount,unit,group:group(name)})),steps,
    },
  })),
)
