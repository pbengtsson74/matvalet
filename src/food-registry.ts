export const fallbackFood = './food/neutral.svg'

export interface ImageCompatibility {
  category: string
  // Each pattern must match at least one ingredient.
  ingredients: readonly RegExp[]
  title?: RegExp
}

interface CategoryImage {
  file: string
  match?: ImageCompatibility
}

interface DishImage {
  group: string
  aliases: readonly string[]
  file: string
  match: ImageCompatibility
  related?: readonly string[]
}

const stroganoff = {category:'Fläsk',ingredients:[/^falukorv\b/i,/^ris\b/i,/grädde/i]}

// The approved CSV supplies the group and file. Ingredient guards describe
// what must be present for that photo to also represent a recipe variant.
function dish(id: number, group: string, category: string, ingredients: string[], aliases: string[], related?: string[]): DishImage {
  const patterns = ingredients.map(name => new RegExp('^'+name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')+'$', 'iu'))
  return {group, file:`IMG-${String(id).padStart(3,'0')}.webp`, aliases, related, match:{category,ingredients:patterns}}
}

export const dishImages: readonly DishImage[] = [
  dish(1, "kyckling-i-citronsas", "Kyckling", ["kycklingfilé", "citron", "broccoli", "ris"], ["Krämig citronkyckling", "Citronkyckling"]),
  dish(3, "kyckling-med-rostade-rotfrukter", "Kyckling", ["kycklingfilé", "potatis", "morot"], ["Kycklingplåt med rostad potatis"], ["kyckling-honung-senap"]),
  dish(4, "kyckling-fajitas", "Kyckling", ["kycklingfilé", "paprika", "tortillabröd"], ["Kycklingfajitas med paprika"]),
  dish(5, "kyckling-peppargryta", "Kyckling", ["kycklinglårfilé", "äpple", "svartpeppar", "potatis"], ["Kycklinggryta med svartpeppar och äpple"]),
  dish(6, "kyckling-sate", "Kyckling", ["kycklingfilé", "jordnötssmör", "gurka", "ris"], ["Jordnötskyckling med gurka och ris"]),
  dish(7, "kyckling-schnitzel", "Kyckling", ["kycklingfilé", "potatis", "gröna ärtor", "ströbröd"], ["Kycklingschnitzel med ärtor och potatis"]),
  dish(8, "kyckling-kokoscurry", "Kyckling", ["kycklinglårfilé", "blomkål", "röd currypasta", "ris"], ["Röd kycklingcurry med blomkål"]),
  dish(9, "kyckling-merguez", "Kyckling", ["kycklingfärs", "morot", "potatis"], ["Kryddiga kycklingbiffar med rostade rotfrukter"]),
  dish(10, "kyckling-adobo", "Kyckling", ["kycklinglårfilé", "sojasås", "vinäger", "ris"], ["Kyckling adobo med ris"]),
  dish(11, "kyckling-jambalaya", "Kyckling", ["kycklingfilé", "ris", "paprika"], ["Jambalaya med kyckling och paprika"]),
  dish(12, "kyckling-paprikash", "Kyckling", ["kycklinglårfilé", "paprikapulver", "crème fraîche", "potatis"], ["Ungersk paprikakyckling med kokt potatis"]),
  dish(13, "kyckling-ingefara-nudlar", "Kyckling", ["kycklingfilé", "risnudlar", "vitkål", "ingefära"], ["Ingefärsnudlar med kyckling och vitkål"]),
  dish(14, "grekisk-kyckling-med-potatissallad", "Kyckling", ["kycklingfilé", "potatis", "citron"], ["Kycklingspett med citronpotatissallad"]),
  dish(15, "kyckling-mango-curry", "Kyckling", ["kycklingfilé", "mango", "ris"], ["Kycklingwok med mango och ris"]),
  dish(16, "kyckling-kebabbowl", "Kyckling", ["kycklinglårfilé", "potatis", "gurka", "naturell yoghurt"], ["Kycklingkebab med klyftpotatis och yoghurtsås"]),
  dish(17, "kyckling-broccoli-gratang-ris", "Kyckling", ["kycklingfilé", "ris", "broccoli", "riven ost"], ["Broccoli- och kycklinggratäng med ris"]),
  dish(18, "kyckling-sparris-pasta", "Kyckling", ["kycklingfilé", "pasta", "sparris", "parmesan"], ["Kycklingpasta med sparris och parmesan"]),
  dish(19, "kyckling-honung-senap", "Kyckling", ["kycklingfilé", "morot", "palsternacka", "dijonsenap", "honung"], ["Honungs- och senapskyckling med rotfrukter"]),
  dish(22, "kottbullar-brunsas", "Nöt", ["blandfärs", "potatis", "smör", "matlagningsgrädde"], ["Köttbullar med brunsås och kokt potatis"]),
  dish(25, "tacos-med-notfars", "Nöt", ["nötfärs", "tortillabröd", "vitkål"], ["Tacopanna med nötfärs"]),
  dish(26, "shepherd-kottfarspaj", "Nöt", ["nötfärs", "potatis", "morot", "gröna ärtor"], ["Köttfärspaj med potatistäcke"]),
  dish(27, "moussaka-aubergine", "Nöt", ["nötfärs", "aubergine", "potatis", "krossade tomater"], ["Moussaka med aubergine och nötfärs"]),
  dish(28, "kottfars-paprikagulasch", "Nöt", ["nötfärs", "potatis", "paprika", "krossade tomater"], ["Snabb gulaschsoppa med nötfärs"]),
  dish(29, "lovbiff-svampgryta", "Nöt", ["lövbiff", "champinjoner", "ris", "crème fraîche"], ["Lövbiffstroganoff med champinjoner"]),
  dish(30, "notfars-kofta", "Nöt", ["nötfärs", "bulgur", "naturell yoghurt"], ["Nötfärskofta med bulgur och örtyoghurt"]),
  dish(31, "lasagne-spenat", "Nöt", ["nötfärs", "lasagneplattor", "spenat", "krossade tomater"], ["Lasagne med nötfärs och spenat"]),
  dish(32, "hamburgare-potatis", "Nöt", ["nötfärs", "potatis", "hamburgerbröd"], ["Hemgjorda hamburgare med potatisklyftor"]),
  dish(33, "notfars-koreansk-risbowl", "Nöt", ["nötfärs", "ris", "morot", "gurka"], ["Koreanskinspirerad nötfärsbowl med morot"]),
  dish(34, "biff-broccoli-svartpeppar", "Nöt", ["lövbiff", "broccoli", "ris", "svartpeppar"], ["Lövbiff med broccoli och svartpeppar"]),
  dish(35, "kottfarslimpa-rotmos", "Nöt", ["blandfärs", "potatis", "kålrot", "morot"], ["Köttfärslimpa med rotmos"]),
  dish(36, "kottfarsknyten-kal", "Nöt", ["nötfärs", "vitkål", "ris", "potatis"], ["Kåldolmar med risfärs och kokt potatis"]),
  dish(37, "kalpudding-not", "Nöt", ["nötfärs", "vitkål", "äpple", "ris"], ["Kålpudding med nötfärs och äpple"]),
  dish(38, "kottfars-crepes", "Nöt", ["nötfärs", "champinjoner", "vetemjöl", "ägg", "riven ost"], ["Gratinerade crêpes med färs och svamp"]),
  dish(39, "nottaco-gratang", "Nöt", ["nötfärs", "potatis", "majs", "krossade tomater", "riven ost"], ["Tacogratäng med potatistärningar"]),
  dish(40, "lovbiff-sobanudlar", "Nöt", ["lövbiff", "risnudlar", "champinjoner"], ["Lövbiff med nudlar och svamp"]),
  dish(41, "korvstroganoff", "Fläsk", ["falukorv", "ris", "krossade tomater", "matlagningsgrädde"], ["Korvstroganoff med ris", "Korv Stroganoff", "Korv Stroganoff med ris", "Korv Stroganov", "Falukorv Stroganoff med ris", "Korv Stroganov med ris"]),
  dish(42, "falukorv-appel-curry", "Fläsk", ["falukorv", "äpple", "ris", "curry"], ["Korvpanna med äpple och curry"]),
  dish(43, "flaskfars-hoisin-nudlar", "Fläsk", ["fläskfärs", "risnudlar", "morot", "sojasås"], ["Fläskfärsnudlar med morot och soja"]),
  dish(44, "flaskkotlett-appelsky", "Fläsk", ["fläskkotlett", "potatis", "äpple", "gul lök"], ["Fläskkotlett med äpple och löksky"]),
  dish(45, "flaskfile-senap", "Fläsk", ["fläskfilé", "dijonsenap", "gröna ärtor", "potatis"], ["Fläskfilé med senapssås och ärtor"]),
  dish(46, "flask-katsu", "Fläsk", ["fläskkotlett", "panko", "vitkål", "ris"], ["Pankopanerad fläskkotlett med kålsallad"]),
  dish(47, "flask-teriyaki", "Fläsk", ["fläskytterfilé", "ris", "broccoli", "sojasås"], ["Fläskstrimlor i teriyakisås"]),
  dish(48, "skinkgratinerad-potatis", "Fläsk", ["skinka", "potatis", "purjolök", "riven ost"], ["Potatis- och skinkgratäng med purjolök"]),
  dish(49, "ugnspannkaka-bacon", "Fläsk", ["bacon", "vetemjöl", "ägg", "morot"], ["Ugnspannkaka med bacon och morotssallad"]),
  dish(50, "flask-sursot-panna", "Fläsk", ["fläskytterfilé", "ananas", "paprika", "ris"], ["Sötsur fläskpanna med ananas"]),
  dish(51, "flaskkotlett-skysvamp", "Fläsk", ["fläskkotlett", "korngryn", "champinjoner"], ["Kotletter med svampsky och korngryn"]),
  dish(52, "hasselback-korv", "Fläsk", ["falukorv", "potatis", "tomat", "riven ost"], ["Ugnsfalukorv med tomat och hasselbackspotatis"]),
  dish(53, "bacon-pasta-agg", "Fläsk", ["bacon", "pasta", "ägg", "parmesan"], ["Pasta med bacon, ägg och parmesan"]),
  dish(54, "raggmunk-bacon", "Fläsk", ["bacon", "potatis", "ägg", "äpple"], ["Raggmunk med bacon och äpple"]),
  dish(55, "skinkpaj-purjo", "Fläsk", ["skinka", "purjolök", "vetemjöl", "timjan"], ["Skinkpaj med purjolök och timjan"]),
  dish(56, "pasta-med-rostad-paprika", "Vegetariskt", ["pasta", "paprika", "krossade tomater"], ["Tomatpasta med ugnsrostad paprika"]),
  dish(57, "kramig-svamppasta", "Vegetariskt", ["pasta", "champinjoner", "spenat", "matlagningsgrädde"], ["Svamppasta med spenat"]),
  dish(58, "halloumi-med-couscous", "Vegetariskt", ["halloumi", "couscous", "citron"], ["Halloumi med citroncouscous"]),
  dish(59, "stekt-potatis-med-agg", "Vegetariskt", ["ägg", "potatis", "paprika"], ["Ägg- och potatispanna"]),
  dish(60, "aggstekt-ris", "Vegetariskt", ["ris", "ägg", "gröna ärtor"], ["Äggstekt ris med ärtor"]),
  dish(61, "morotssoppa", "Vegetariskt", ["morot", "potatis", "rapsolja"], ["Morotssoppa med frasigt bröd"]),
  dish(62, "mac-cheese", "Vegetariskt", ["pasta", "riven ost", "mjölk", "gröna ärtor"], ["Makaroner i ostsås med rostade ärtor"]),
  dish(63, "aubergine-feta", "Vegetariskt", ["aubergine", "bulgur", "fetaost", "tomat"], ["Bulgur med rostad aubergine och fetaost"]),
  dish(64, "potatis-tortilla", "Vegetariskt", ["potatis", "ägg", "tomat"], ["Spansk potatistortilla med tomat"]),
  dish(65, "rodbetsbiffar-havre", "Vegetariskt", ["rödbeta", "havregryn", "potatis"], ["Rödbetsbiffar med havre och potatis"]),
  dish(66, "potatis-purjolokssoppa", "Vegetariskt", ["potatis", "purjolök", "solrosfrön"], ["Potatis- och purjolökssoppa med rostade frön"]),
  dish(67, "broccolisoppa-ost", "Vegetariskt", ["broccoli", "potatis", "riven ost"], ["Broccolisoppa med potatis och ost"]),
  dish(68, "bakpotatis-svamp", "Vegetariskt", ["potatis", "champinjoner", "crème fraîche"], ["Bakpotatis med krämig svampröra"]),
  dish(69, "spenat-feta-paj", "Vegetariskt", ["spenat", "fetaost", "ägg", "vetemjöl"], ["Spenat- och fetapaj"]),
  dish(70, "ungspizza-gronsaker", "Vegetariskt", ["pizzadeg", "mozzarella", "krossade tomater", "paprika"], ["Plåtpizza med paprika och mozzarella"]),
  dish(71, "ugnsbakad-citronlax", "Fisk", ["laxfilé", "broccoli", "citron", "potatis"], ["Citronlax med krispig broccoli"]),
  dish(72, "torsk-smorsky-rodbetor", "Fisk", ["torskfilé", "rödbeta", "potatis", "smör"], ["Stekt torsk med brynt smör och rödbetor"]),
  dish(73, "torsk-tomat-oliver", "Fisk", ["torskfilé", "krossade tomater", "oliver", "potatis"], ["Tomatbakad torsk med oliver"]),
  dish(74, "fiskgratang-dill", "Fisk", ["sejfilé", "potatis", "mjölk", "dill"], ["Sejgratäng med dill och potatismos"]),
  dish(75, "lax-teriyaki", "Fisk", ["laxfilé", "ris", "broccoli", "sojasås"], ["Ugnslax med teriyaki och ris"]),
  dish(76, "torsk-fisktacos", "Fisk", ["torskfilé", "tortillabröd", "vitkål", "panko"], ["Fisksnitslar i tacos med kålsallad"]),
  dish(77, "torsk-fisksoppa", "Fisk", ["torskfilé", "potatis", "matlagningsgrädde", "dill"], ["Fisksoppa med torsk, potatis och dill"]),
  dish(78, "lax-potatis-biffar", "Fisk", ["laxfilé", "potatis", "ströbröd", "naturell yoghurt"], ["Laxbiffar med potatis och örtsås"]),
  dish(79, "rakrisotto", "Skaldjur", ["räkor", "risottoris", "gröna ärtor", "smör"], ["Citronrisotto med räkor och ärtor"]),
  dish(80, "rakcurry-kokos", "Skaldjur", ["räkor", "kokosmjölk", "ris", "röd currypasta", "lime"], ["Räkor i kokos- och limecurry"]),
]

export const categoryImages: readonly CategoryImage[] = [
  {file:'beef.webp',match:{category:'Nöt',title:/köttbull/i,ingredients:[/^(bland|nöt)färs/i,/^potatis/i]}},
  {file:'casserole.webp'}, // The filling is indeterminate.
  {file:'chicken.webp',match:{category:'Kyckling',title:/ugnskyckling|kycklingplåt|rostad kyckling|grillad kyckling/i,ingredients:[/^kyckling(filé|lårfilé)/i]}},
  {file:'pasta.webp'}, // The topping is indeterminate.
  {file:'pizza.webp'}, // The topping is indeterminate.
  {file:'pork.webp',match:{category:'Fläsk',title:/fläskfilé/i,ingredients:[/^fläskfilé/i,/^sallad|^ruccola|^rucola/i]}},
  {file:'potato.webp',match:{category:'Vegetariskt',title:/^(rostad potatis|klyftpotatis)\b/i,ingredients:[/^potatis/i]}},
  {file:'rice.webp',match:{category:'Kyckling',title:/rispanna|risbowl|kycklingris/i,ingredients:[/^kyckling(filé|lårfilé)/i,/^ris\b/i]}},
  {file:'sausage.webp',match:{...stroganoff,title:/korv.*stroganoff|korv.*stroganov/i}},
  {file:'soup.webp',match:{category:'Vegetariskt',title:/tomatsoppa/i,ingredients:[/tomat/i]}},
  {file:'stew.webp',match:{category:'Nöt',title:/nötgryta|köttgryta|högrevsgryta/i,ingredients:[/^högrev|^grytbitar av nöt/i,/^morot/i]}},
  {file:'vegetable.webp',match:{category:'Vegetariskt',title:/rostad.*grönsak|grönsak.*rostad/i,ingredients:[/^paprika|^zucchini/i]}},
]

export const foodFiles = [...new Set([fallbackFood.slice(2),...categoryImages.concat(dishImages).map(entry=>'food/'+entry.file)])].sort()
