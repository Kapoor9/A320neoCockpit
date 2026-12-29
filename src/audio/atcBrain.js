// The controller you talk to (Kennedy Ground / Tower at JFK, Delhi Ground / Tower at Delhi): understands the pilot's call
// (already turned into text), keeps the flight's details and answers in the airport's phraseology (US at JFK, ICAO at Delhi) - never the same wording twice in a row,
// and a repeated request gets an answer that says the same thing differently.
// The first call fixes the callsign for the flight; the flight is kept for this browser session only.
// It answers from what it can see (control.js: every aircraft, the runways, the wind): nothing is left to chance but the wording.
// Everything is rules and phrase banks: no network, no outside service. To add a call: add a pattern in INTENTS and
// an entry in the handler table (H) below; wording lives in BANK.
import { dig, rwy, freq, GROUND, TOWER, DEPARTURE, setRng, S, plain } from './atcPhrases.js';
import { APT, OWN_STAND, STANDS, PLACE, pushFace, onAirport, hasAirport } from '../world/airport.js';
import { Path, runwayEnd, runway, RUNWAYS, HOLD, DEP, ARR, twy, compass, miles, angDiff, hdgOf, dist } from './control.js';

// Every choice the controller makes (wording, squawk, route, runway roll...) comes from a seeded generator kept in the
// flight state. Replaying the same state gives the same reply, so likely replies can be voiced before you call.
let RNG = Math.random;
const R = () => RNG(), pick = (a) => a[Math.floor(R() * a.length)], chance = (p) => R() < p, int = (a, b) => a + Math.floor(R() * (b - a + 1));
const STORE = 'a320.atc.flight';
const CITIES = ['Boston', 'Washington', 'Dulles', 'Chicago', 'Atlanta', 'Miami', 'Orlando', 'Lauderdale', 'Tampa', 'Los Angeles', 'San Francisco', 'Las Vegas', 'Seattle', 'Denver', 'Dallas', 'Houston', 'Toronto', 'Montreal', 'San Juan', 'Cancun', 'Dublin', 'Madrid', 'Rome', 'Tel Aviv', 'Mexico City', 'Delhi', 'Mumbai', 'Bengaluru', 'Bangalore', 'Chennai', 'Kolkata', 'Hyderabad', 'Goa', 'Pune', 'Ahmedabad', 'Jaipur', 'Lucknow', 'Srinagar', 'Guwahati', 'Kochi', 'Cochin', 'Amritsar', 'Chandigarh', 'Varanasi', 'Patna', 'Indore', 'Nagpur', 'Bhopal', 'Leh', 'Dehradun', 'Dubai', 'Doha', 'London', 'Heathrow', 'Frankfurt', 'Singapore', 'Bangkok', 'Kathmandu', 'Abu Dhabi', 'Riyadh', 'Paris', 'Tokyo', 'Colombo', 'Dhaka', 'Male', 'Muscat', 'Sharjah', 'Kuala Lumpur', 'Hong Kong', 'Istanbul', 'New York', 'Toronto'];
let FIXES, STATION, APP, LOW, US, PR, HP, HPS, GN, TN, DN, BYE2, NM;
onAirport(() => {
  FIXES = PLACE.fixes; STATION = { ground: PLACE.ground, tower: PLACE.tower, approach: PLACE.departure }; APP = PLACE.departure.replace(/(Departure|Radar)$/, 'Approach');
  LOW = Math.ceil(((PLACE.elev || 0) + 1900) / 500) * 500;   // the height you join the ILS at: some 2000 ft above the airport, wherever that is
  US = PLACE.style === 'us'; PR = US ? 'altimeter' : 'Q N H'; HP = US ? 'runway' : 'holding point runway'; HPS = US ? 'runway' : 'holding point';
  GN = PLACE.ground; TN = PLACE.tower; DN = PLACE.departure; BYE2 = US ? 'so long' : PLACE.hello || 'good day'; NM = PLACE.name.toLowerCase();
});
const NATO_WORDS = 'alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima mike november oscar papa quebec romeo sierra tango uniform victor whiskey xray yankee zulu';
const TWY = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Golf', 'Hotel', 'Juliet', 'Kilo', 'Lima', 'Mike', 'November', 'Papa', 'Sierra', 'Tango', 'Victor', 'Whiskey', 'Yankee', 'Zulu'];
const SPOKEN = { spicejet: 'Spice jet', speedbird: 'Speed bird', ifly: 'Eye fly', akasa: 'Akasa', indigo: 'Indigo', jetblue: 'Jet Blue', endeavor: 'Endeavor', republic: 'Republic', alaska: 'Alaska', shamrock: 'Shamrock', american: 'American', delta: 'Delta', united: 'United' };
const OPP = { east: 'west', west: 'east', north: 'south', south: 'north' };

// ------------------------------------------------------------------ what the pilot said, cleaned up
const NUM = { zero: '0', oh: '0', one: '1', two: '2', three: '3', tree: '3', four: '4', five: '5', fife: '5', six: '6', seven: '7', eight: '8', nine: '9', niner: '9' };
const TEEN = { ten: '10', eleven: '11', twelve: '12', thirteen: '13', fourteen: '14', fifteen: '15', sixteen: '16', seventeen: '17', eighteen: '18', nineteen: '19' }, TENS = { twenty: '2', thirty: '3', forty: '4', fifty: '5', sixty: '6', seventy: '7', eighty: '8', ninety: '9' };
export function normalize(raw) {
  let t = ' ' + raw.toLowerCase().replace(/(\d)(er|r)\b/g, '$1').replace(/\b(\d) to knots\b/g, '$1 2 knots').replace(/(\d),(\d{3})\b/g, '$1$2') + ' ';
  t = t.replace(/\b(ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen)\b/g, (w) => TEEN[w]).replace(/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[\s-]+(one|two|three|four|five|six|seven|eight|nine|niner))?\b/g, (_, a, b) => TENS[a] + (b ? NUM[b] : '0'));
  t = t.replace(/\b(zero|oh|one|two|three|tree|four|five|fife|six|seven|eight|nine|niner)\b/g, (w) => NUM[w]);
  t = t.replace(/\b(\d) (thousand|hundred)\b/g, (_, d, u) => d + (u === 'thousand' ? '000' : '00'));   // "four thousand" -> "4000"
  t = t.replace(/\b(\d)\b(?:[\s,\-]+\b(\d)\b)+/g, (m) => m.replace(/[^\d]/g, ''));   // "2, 4 5" -> "245"
  t = t.replace(/(\d)\s*(?:decimal|point|dot)\s*(\d)/g, '$1.$2');
  t = t.replace(/\btake[\s-]?off\b/g, 'takeoff').replace(/\bpush[\s-]?back\b/g, 'pushback').replace(/\bstart[\s-]?up\b/g, 'startup');
  return t.replace(/[^a-z0-9.\s]/g, ' ').replace(/(?<!\d)\.|\.(?!\d)/g, ' ').replace(/\s+/g, ' ').trim();
}
// ------------------------------------------------------------------ misheard words -> the word that was meant
// Speech recognition hears "deli ground", "texi", "push bag", "in the go 245": phrase fixes first, then every word is
// matched to the radio vocabulary with a small spelling tolerance (1 letter on short words, 2 on long ones).
const AIRLINE_WORDS = ['jetblue', 'endeavor', 'republic', 'alaska', 'shamrock', 'indigo', 'spicejet', 'akasa', 'vistara', 'emirates', 'qatari', 'etihad', 'speedbird', 'lufthansa', 'singapore', 'thai', 'saudia', 'united', 'virgin', 'allied', 'express', 'india', 'air', 'gulf', 'france', 'japan', 'china', 'british', 'american', 'delta', 'qantas', 'turkish', 'oman', 'kuwaiti', 'cathay', 'alliance'];
// words a misheard word may be corrected TO: everyday radio words, callsigns, the alphabet, cities. Words that change
// what happens in a serious way (mayday, reject, abort, stop, emergency) are never guessed: they must be heard clearly.
const VOCAB = new Set(('crossing cross traffic vectors heading climb descend approach established final landing land inbound around braking position route progressive unable direct delay center centre kennedy changi singapore altimeter delhi ground tower delivery departure request requesting clearance pushback startup taxi takeoff ready runway holding point short lined wait cleared squawk qnh weather information atis radio check vacated stand gate frequency wilco roger copy standby affirm negative approved facing east west north south destination temperature morning afternoon evening namaste contact monitor engines running heading metar position traffic '
  + NATO_WORDS + ' ' + AIRLINE_WORDS.join(' ') + ' ' + CITIES.join(' ').toLowerCase()).split(/\s+/));
// everyday words that are never "corrected" even when close to a radio word (about/abort, where/tower, ...)
const COMMON = 'able actually address afraid agree ahead airport allow alone along already alright although always among annoying another answer anybody anymore anyone anything anyway apart appear area aren asked asking asleep assign assigned attention awake away awesome awful baby bad badly basically beautiful because become bed believe best better between bird birds blind block blocking blue board book boring boss both bother break breaking brother bruh buddy build busy cabin called calling calls calm camera cannot captain careful cars case cause certain chance changed changing check child children choose circuit circuits city clean clock close closed closer closest cloud clouds coffee cold coming complain complete computer confirm confused cool copilot correct could couldn count couple crazy crew damn dark date days dead deal dear decide deep didn different difficult dinner direction directions doesn door doors doubt down dream drink drive drop during early easy eating either else empty enough enter entire even event everybody everyone everything exact exactly excuse expect expected explain extra eyes face fact fair fall family fast faster father feel feeling feels feet fellow field figure fill finally find fine finish finished first fixed flew flight flights flown flying food forget forgot former forward found free fresh friend friends front fuck fucking fuel full funny further game games gate gear getting girl given gives glad gone gonna gotta great group guess guys half hand hands happen happened happening hard hate having head hearing heart heavy held help helpful here hero himself hold holds home hope hoping horrible hour hours house huge human hundred hungry hurry hurt idea idiot ignore imagine important insane inside instead issue itself join joke joking jump kidding kids kill kind kindly knew known knows late later laugh learn least leave leaving less let lets light lights likely line lines listen listening little live living local located locked longer looked looking looks lose losing lots loud lovely lower lunch madam main making male manage matter mean means meant meet mention message middle might mile mind mine minute minutes miss missed missing mistake moment money month moon more morning mother move movie music myself name named names near nearest nearly need needed needs nervous never news night nobody none normal nose nothing notice nowhere okay older once online open opened opinion order others ourselves outside own page pain paper park parked parking part party pass passed passenger passengers past path pause people perfect perhaps person phone pick picture piece pilot place plan planning play played pleasure plenty plus point police poor possible pretty probably promise proper properly proud pull push pushed pushing puts question questions quick quickly quiet quite rain raining raise rather reach reached read reading real really remember repeat reply report reporting required rest rich ride road rock room rough round rude running rush safe safety said saying says scared schedule school screen seat seats second seconds secure seeing seem seems seen self send sense sent serious seriously service seven several shall share sharp short shortest should shouldn show showing shown shut sick side sight signal silly simple simply since single sister sitting situation sleep sleepy slightly slow slower slowly small smart smoke smooth snow soft some somebody somehow someone something sometimes somewhere soon sound sounds south space speak speaking special speed speeding stay staying step steps still stopped story straight strange street strong stuck student stuff stupid such sudden suddenly suggest sunset super supposed sure surely swear switch talk talked talking tall taste teach team tell telling terrible test thanks themselves they thing things think thinking third though thought through throw tight till tired together told tonight took total totally touch touchdown touched tough toward towards town track train tried trip trouble true trust truth trying turned turning twice type under understand understood unless unlike until upon upset used useful using usual usually valid view visit voice waited walk wants warm warning wasn watch watching water ways weird weren whatever whenever wherever whether whole whose wide wife wild wind window windows wing wings wish within without woman wonder wonderful wondering word words worked working works world worried worry worse worst worth wouldn write wrong yeah year years young yourself';   // the words people use when they simply talk
const KEEP = new Set('long longer much soon many number delay waiting wait turn progressive who which why aircraft plane planes airline behind front wet slippery busy happy merry christmas diwali nice work higher lower instead lost cancel intersection holdup problem reason hear heard catch going gone around landing landed rolling roll whats thats whos moving stopped passing about above after again also back been before being both bring call came come could does done down each even every from give going good have here into just keep know last like look make many maybe more most much must need next only other over please right said same some such take than thank thanks that them then there these they this those time today tomorrow very want well were what when where which while will with would your yours left right stop power water about after hello sorry truck catering weather '.concat(COMMON).split(' '));
const PHRASES = [
  [/\b(canady|kenedy|kennedys|kenned[ie]|canidy|kennedy's)\b(?= (ground|tower|delivery|clearance|departure))/g, 'kennedy'], [/\bjet\s?blue\b|\bjet blew\b/g, 'jetblue'],
  [/\b(alti meter|ultimeter|altimeters)\b/g, 'altimeter'],
  [/\b(deli|delly|dilly|dilli|dehli|delhis|daily|deli's|dili)\b(?= (ground|tower|delivery|departure))/g, 'delhi'],
  [/\b(changey|changee|chungi|changi's|chang ?ee|chan gee)\b/g, 'changi'], [/\bsinga ?pore\b|\bsingapor\b/g, 'singapore'],
  [/\bpush(ed)?\s+(bag|pack|bank|back|backed|pack)\b/g, 'pushback'], [/\bpush and start\b/g, 'pushback and startup'],
  [/\btake\s+(of|on|up|off)\b/g, 'takeoff'], [/\bstart(ed)?\s+(up|app|op)\b/g, 'startup'], [/\brun\s?a?\s?way\b/g, 'runway'],
  [/\b(q n h|q and h|queue and h|cue and h|q nh|qn h|kuna|q h n)\b/g, 'qnh'], [/\b(in the go|in de go|indygo|endigo|indego|indi go|in digo)\b/g, 'indigo'],
  [/\b(spice jet|spicy jet|spice chat)\b/g, 'spicejet'], [/\b(speed bird|speedbirds)\b/g, 'speedbird'], [/\b(a kasa|akasha|aakasa|akaasa)\b/g, 'akasa'],
  [/\b(air india express|express india)\b/g, 'express india'], [/\bholding\s+short\b/g, 'holding short'], [/\bline\s+up\b/g, 'lineup'],
  [/\b(may day)\b/g, 'mayday'], [/\b(squak|squawks|square|squad|squawked)\b(?= \d)/g, 'squawk'], [/\bready to go\b/g, 'ready'],
];
function lev(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9; const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
const fixCache = new Map();
function fixWord(w) {
  if (w.length < 4 || /\d/.test(w) || VOCAB.has(w) || KEEP.has(w)) return w;
  if (fixCache.has(w)) return fixCache.get(w);
  let best = w, bd = w.length >= 7 ? 2 : 1;
  for (const v of VOCAB) { if (v.length < 4 || v.includes(' ')) continue; const d = lev(w, v); if (d < bd || (d === bd && best === w && d <= (w.length >= 7 ? 2 : 1))) { if (d <= (w.length >= 7 ? 2 : 1)) { best = v; bd = d; } } }
  fixCache.set(w, best); return best;
}
const HEARD = [[/\brun ?with (?=\d)/g, 'runway '], [/\b(taxi|taxiing) (wire|why|buy|by|wear)\b/g, '$1 via'], [/\btaxi (?:with|way) (?=(alpha|bravo|charlie|delta|echo|foxtrot|golf|hotel|juliet|kilo|lima|mike|november|papa|quebec|romeo|sierra|tango|uniform|victor|whiskey|yankee|zulu)\b)/g, 'taxiway '], [/\blever\b/g, 'lima'], [/^(old|hole|whole) short\b/g, 'hold short'], [/\bholding possession\b/g, 'holding position'], [/\b(individual|india|and (?:you )?go(?: to)?|in the go) (?=\d{3,4}\b)/g, 'indigo '], [/\bline ?up\b/g, 'line up'], [/\bdate of (our|my|the) clearance\b/g, 'status of $1 clearance']];
export function understand(raw) {
  let t = normalize(raw);
  // what the recogniser makes of radio words now and then
  for (const [re, to] of HEARD) t = t.replace(re, to);
  for (const [re, to] of PHRASES) t = t.replace(re, to);
  t = t.split(' ').map(fixWord).join(' ');
  for (const [re, to] of PHRASES) t = t.replace(re, to);
  return t.replace(/\blineup\b/g, 'line up');
}
const numbers = (t) => t.match(/\d+(?:\.\d+)?/g) || [];
const has = (t, re) => re.test(t);

const STOP = /^(request|requesting|ready|radio|with|for|at|on|holding|good|morning|evening|afternoon|namaste|hello|hi|is|and|the|we|are|stand|bay|gate|information|runway|taxi|pushback|startup|clearance|vacated|clear|lined|line|mayday|pan|say|time|delhi|deli|dehli|dilli|kennedy|ground|tower|delivery|departure|this)$/;
function parseCallsign(t) {
  const w = t.replace(/^(\w+\s+)?(ground|tower|delivery|departure)\b/, ' ').replace(/\b((delhi|kennedy|singapore|changi)\s+)?(ground|tower|delivery|clearance)\b/g, ' ').replace(/\b(good (morning|afternoon|evening|day)|namaste|hello|hi)\b/g, ' ').trim().split(' ').filter(Boolean);
  const i = w.findIndex((x) => /^\d{1,5}$/.test(x)); if (i < 1) return null;
  const name = []; for (let j = i - 1; j >= 0 && name.length < 3 && !STOP.test(w[j]); j--) name.unshift(w[j]);
  const stn = new Set([PLACE.ground, PLACE.tower, PLACE.departure, PLACE.city].join(' ').toLowerCase().replace(/\b(ground|tower|departure|approach|radar)\b/g, ' ').split(/\s+/)); while (name.length > 1 && stn.has(name[0])) name.shift();   // "Newark, Indigo 2398": the station he calls is not part of his name
  if (!name.length) return null;
  let num = w[i]; const k = w[i + 1]; if (k && TWY.map((x) => x.toLowerCase()).includes(k)) num += ' ' + k;
  return { name: name.join(' '), num };
}
export const cityIn = (t) => CITIES.find((c) => t.includes(c.toLowerCase()));

// ------------------------------------------------------------------ intents, checked in order
const INTENTS = [
  ['mayday', /\b(mayday|may day|pan pan|emergency)\b/],
  ['goAround', /\b(go|going|went) around\b|\bmissed approach\b/],
  ['reject', /\breject(ing|ed)?\b|\babort(ing|ed)?\b|\bstopping\b/],
  ['radio', /\bradio check\b|\bhow do you read\b|\bread(ing)? me\b/],
  ['sayAgain', /\bsay again\b|\bsay that again\b|\brepeat (that|the|your|last)\b|\b(did not|didn t|not) (copy|get that|catch that|hear)\b/],
  ['status', /\b(are|am) (we|i) (still )?cleared\b|\b(confirm|verify)\b.*\bcleared\b|\bwhat (am i|are we|was i|were we) cleared\b|\b(say|confirm|what s|what is|what was|verify)\b.*\b(assigned|my|our) (heading|altitude|clearance|instructions?)\b|\bwhat did (i|we) (ask|request)\b/],
  ['distance', /\bhow far\b|\bhow many (more )?miles\b|\bdistance\b|\bmiles (left|to (go|run))\b/],
  ['time', /\btime check\b|\bwhat time\b/],
  ['why', /\bwhy\b|\bwaiting for\b|\bwhat s (the )?(hold|holdup|delay|problem|reason)\b|\bwhat is the (hold|delay|reason|problem)\b|\breason for\b/],
  ['howLong', /\bhow (long|much longer|many|soon)\b|\b(any|expected?|expecting) delay\b|\bdelay\b|\bwhat number\b|\bare we number\b|\bam i number\b|\bnumber 1\b/],
  ['nextTurn', /\bnext (turn|taxiway)\b|\bwhich way\b|\bprogressive\b|\blost\b|\bleft or right\b|\bwhere (do|should|to) (we|i)?\b|\b(confirm|say|what is|what s)\b.*\b(route|taxi route)\b/],
  ['where', /\bwhere (am i|are we)\b|\bwhat taxiway\b|\bour position\b|\bmy position\b/],
  ['traffic', /\b(who|which|what)\b.*\b(traffic|aircraft|plane|that|ahead|left|right|behind|airline)\b|\b(any|see|where s the|where is the|looking for)\b.*\b(traffic|aircraft|plane)\b|\btraffic (in sight|check)\b/],
  ['braking', /\bbraking\b|\brunway condition\b|\brunway (is )?wet\b|\bslippery\b/],
  ['returnStand', /\b(taxi back|return|back|go back) to (the |our |my )?(stand|gate|bay|apron|ramp)\b|\breturn(ing)? to (stand|gate|bay)\b/],
  ['cross', /\bcross(ing)?\b/],
  ['arrival', /\bvacated\b|\bclear of (the )?runway\b|\boff the runway\b/],
  ['land', /\bland(ing)?\b|\bestablished\b|\bfinal\b|\bto go for\b|\binbound\b|\bon the (ils|localizer|approach)\b/],
  ['vectors', /\bvectors?\b|\b(ils|visual|rnav) approach\b|\brequest(ing)? approach\b|\b(return|come back|coming back|returning) to (the )?(field|airport|kennedy|jfk|delhi|changi|singapore)\b|\bdivert/],
  ['level', /\b(climb|descend|descent|higher|lower|flight level)\b/],
  ['heading', /\b(heading|direct|turn (left|right)|deviat(e|ion|ing))\b/],
  ['clearance', /\bclearance\b|\bready to copy\b|\bifr\b/],
  ['push', /\bpushback\b|\bpush\b/],
  ['startup', /\bstartup\b|\bengine start\b|\bstart (the )?engines?\b|\brequest(ing)? start\b/],
  ['linedUp', /\blined up\b|\bline up and wait\b|\bon the runway\b|\bready on runway\b|\bcan we (line up|go|roll)\b|\bready to roll\b/],
  ['readyDep', /\bready for (departure|takeoff|the runway)\b|\bready\b.*\bholding\b|\bholding (point|short)\b|\brequest(ing)? (takeoff|departure|line up)\b|\bcleared? (for )?takeoff\b|\b(fully )?ready\b.*\brunway\b|\bshort of (runway )?\d/],
  ['taxi', /\btaxi\b/],
  ['rwyChange', /\brunway \d|\b\d{1,2} (left|right|center|centre)\b/],
  ['unable', /\bunable\b|\bnegative\b|\b(can t|cannot|can not) (do|accept|make)\b/],
  ['freq', /\bfrequency\b/],
  ['qnh', /\b(qnh|altimeter)\b/],
  ['windCheck', /\bwind\b/],
  ['info', /\b(weather|atis|temperature|visibility|runway in use|active runway|which runway|what runway|metar|information|rain)\b/],
  ['smalltalk', /\bhow (are|s) (you|it going|your)\b|\b(merry|happy) \w+|\bnice (day|work|job)\b|\bgood job\b|\bbusy (today|tonight|day)\b/],
  ['bye', /\bgood ?day\b|\bbye\b|\bnamaste\b|\bthank(s| you)\b|\bcheers\b|\bsee you\b/],
  ['ack', /^(.* )?(roger|wilco|copy|copied|standing by|standby|stand by|affirm|affirmative|will do|holding|continue|continuing)( .*)?$/],
];
// the plain requests, however they are put; the rest (headings, small talk, thanks) needs more than a word to go by
const PLAIN = new Set(['clearance', 'push', 'startup', 'linedUp', 'readyDep', 'taxi', 'land', 'vectors', 'arrival', 'returnStand', 'freq', 'unable', 'radio', 'sayAgain', 'time', 'braking', 'where', 'nextTurn', 'distance', 'howLong', 'why', 'traffic', 'status', 'cross', 'rwyChange']);
export const QUESTION = /\b(why|how long|how many|how much|how soon|where|who|which|what|is there|are we|am i|can we|can i|could we|may we|do we|do you|any traffic)\b/;

// ------------------------------------------------------------------ wording: several ways to say each thing
export const BANK = {
  noCallsign: [() => `Station calling ${PLACE.name}, say again your callsign.`, () => 'Aircraft calling, say again callsign.', () => 'Last station calling, your callsign was not readable, say again.'],
  unreadable: [(v) => `${v.cs}, say again, you were broken.`, (v) => `${v.cs}, you are unreadable, say again.`, (v) => `${v.cs}, say again your request.`, (v) => `${v.cs}, I did not get that, say again.`],
  contact: [(v) => `${v.cs}, ${v.stn}, ${v.hi}go ahead.`, (v) => `${v.cs}, ${v.stn}, good ${v.tod}, pass your message.`, (v) => `${v.cs}, ${v.stn}, ${v.hi}go ahead with your request.`, (v) => `${v.cs}, ${v.stn}, good ${v.tod}, go ahead.`],
  radio: [(v) => `${v.cs}, ${v.stn}, reading you five.`, (v) => `${v.cs}, loud and clear.`, (v) => `${v.cs}, ${v.stn}, readability five.`, (v) => `${v.cs}, read you five by five.`],
  time: [(v) => `${v.cs}, time ${v.hhmm}.`, (v) => `${v.cs}, the time is ${v.hhmm}.`, (v) => `${v.cs}, time check ${v.hhmm}.`],
  info: [(v) => `${v.cs}, ${PLACE.name} information ${v.atis}, runway ${v.rwy} in use, ${v.wind}, visibility ${v.vis} ${US ? 'miles' : 'kilometres'}, temperature ${v.temp}, ${PR} ${v.qnh}.`,
    (v) => `${v.cs}, ${v.wind}, ${PR} ${v.qnh}, ${v.use} runway ${v.rwy}, information ${v.atis} is current.`,
    (v) => `${v.cs}, current ${PR} ${v.qnh}, ${v.wind}, temperature ${v.temp}, runway ${v.rwy}.`],
  qnh: [(v) => `${v.cs}, ${PR} ${v.qnh}.`, (v) => `${v.cs}, ${PR} ${v.qnh}, ${v.wind}.`, (v) => `${v.cs}, current ${PR} ${v.qnh}.`],
  askDest: [(v) => `${v.cs}, say your destination.`, (v) => `${v.cs}, confirm destination?`, (v) => `${v.cs}, what is your destination?`],
  clearance: [(v) => `${v.cs}, cleared to ${v.dest}, ${v.sid} departure, runway ${v.rwy}, climb ${v.alt}, squawk ${v.sq}.`,
    (v) => `${v.cs}, cleared to destination ${v.dest} via ${v.sid}, runway ${v.rwy}, initial climb ${v.alt}, squawk ${v.sq}.`,
    (v) => `${v.cs}, ${GN}, you are cleared to ${v.dest}, ${v.sid} departure, runway ${v.rwy}, climb and maintain ${v.alt}, squawk ${v.sq}, departure frequency ${v.depf}.`],
  clearanceAgain: [(v) => `${v.cs}, you are already cleared to ${v.dest}, ${v.sid}, runway ${v.rwy}, squawk ${v.sq}.`, (v) => `${v.cs}, your clearance stands: ${v.dest} via ${v.sid}, ${v.alt}, squawk ${v.sq}.`],
  rbCorrect: [(v) => `${v.cs}, readback correct${v.next}.`, (v) => `${v.cs}, correct${v.next}.`, (v) => `${v.cs}, readback is correct${v.next}.`],
  rbWrong: [(v) => `${v.cs}, negative, ${v.fix}.`, (v) => `${v.cs}, correction, ${v.fix}.`, (v) => `${v.cs}, check readback, ${v.fix}.`],
  rbMissing: [(v) => `${v.cs}, read back the ${v.item}.`, (v) => `${v.cs}, readback incomplete, ${v.fix}.`, (v) => `${v.cs}, confirm ${v.fix}.`],
  needClr: [(v) => `${v.cs}, I don't have your clearance yet, request clearance first.`, (v) => `${v.cs}, no clearance on file, call ready to copy.`, (v) => `${v.cs}, request your clearance first, then call for push.`],
  startup: [(v) => `${v.cs}, start up approved, ${PR} ${v.qnh}.`, (v) => `${v.cs}, start up approved, report ready for push.`, (v) => `${v.cs}, ${GN}, start approved, temperature ${v.temp}.`],
  startupAgain: [(v) => `${v.cs}, start up is already approved.`, (v) => `${v.cs}, affirm, you have start up approval.`],
  push: [(v) => `${v.cs}, push back and start up approved, facing ${v.face}.`, (v) => `${v.cs}, push back approved, tail ${v.tail}.`, (v) => `${v.cs}, ${GN}, push and start approved, face ${v.face}, expect runway ${v.rwy}.`, (v) => `${v.cs}, push back approved, facing ${v.face}, report ready for taxi.`],
  pushAgain: [(v) => `${v.cs}, affirm, you are cleared to push, facing ${v.face}.`, (v) => `${v.cs}, push back already approved, face ${v.face}.`, (v) => `${v.cs}, as approved, push facing ${v.face}.`],
  pushWait: [(v) => `${v.cs}, standby, traffic taxiing behind you.`, (v) => `${v.cs}, hold position, an aircraft is passing behind, I'll call you.`, (v) => `${v.cs}, expect push in one minute, traffic behind.`],
  engNotRunning: [(v) => `${v.cs}, report ready for taxi once both engines are running.`, (v) => `${v.cs}, roger, call me when you are ready to taxi with engines running.`, (v) => `${v.cs}, standby, report fully ready.`],
  taxi: US ? [(v) => `${v.cs}, runway ${v.rwy}, taxi via ${v.route}${v.hs}, ${PR} ${v.qnh}.`, (v) => `${v.cs}, ${GN}, runway ${v.rwy}, taxi via ${v.route}${v.hs}.`, (v) => `${v.cs}, taxi to runway ${v.rwy} via ${v.route}${v.hs}.`]
    : [(v) => `${v.cs}, taxi to holding point runway ${v.rwy} via ${v.route}${v.hs}, Q N H ${v.qnh}.`, (v) => `${v.cs}, ${GN}, taxi via ${v.route} to holding point ${v.rwy}${v.hs}.`, (v) => `${v.cs}, taxi holding point runway ${v.rwy}, via ${v.route}${v.hs}.`],
  taxiAgain: [(v) => `${v.cs}, continue as cleared, ${HPS} ${v.rwy} via ${v.route}.`, (v) => `${v.cs}, you are already cleared to taxi, ${v.route}, ${HPS} ${v.rwy}.`, (v) => `${v.cs}, taxi as instructed, ${HP} ${v.rwy}.`],
  rwyOk: [(v) => `${v.cs}, runway ${v.rwy} approved, taxi via ${v.route}.`, (v) => `${v.cs}, approved, expect runway ${v.rwy}, taxi ${v.route}.`],
  rwyNo: [(v) => `${v.cs}, unable, runway ${v.want} not available for departure, continue for ${v.rwy}.`, (v) => `${v.cs}, negative, departures only from ${v.rwy} at this time.`],
  toTower: [(v) => `${v.cs}, contact Tower ${v.twr}, ${v.bye}.`, (v) => `${v.cs}, hold short runway ${v.rwy}, contact Tower ${v.twr}.`, (v) => `${v.cs}, monitor Tower ${v.twr}, ${v.bye}.`],
  wrongToGround: [(v) => `${v.cs}, contact Ground on ${v.gnd} for taxi.`, (v) => `${v.cs}, ${TN}, call Ground ${v.gnd}.`, (v) => `${v.cs}, you need Ground, ${v.gnd}.`],
  wrongToTower: [(v) => `${v.cs}, contact Tower ${v.twr} ${US ? 'approaching the runway' : 'when at the holding point'}.`, (v) => `${v.cs}, for departure call Tower on ${v.twr}.`, (v) => `${v.cs}, that is Tower's frequency, ${v.twr}.`],
  freq: [(v) => `${v.cs}, ${v.which} frequency ${v.f}.`, (v) => `${v.cs}, ${v.which} is on ${v.f}.`],
  luw: [(v) => `${v.cs}, ${TN}, runway ${v.rwy}, line up and wait.`, (v) => `${v.cs}, line up runway ${v.rwy} and wait.`, (v) => `${v.cs}, line up and wait runway ${v.rwy}, one departure ahead.`],
  holdShort: [(v) => `${v.cs}, ${TN}, hold short runway ${v.rwy}, landing traffic.`, (v) => `${v.cs}, hold short of runway ${v.rwy}, one landing on short final.`, (v) => `${v.cs}, hold short, traffic on four mile final.`],
  tko: [(v) => `${v.cs}, ${v.wind}, runway ${v.rwy}, cleared for take off.`, (v) => `${v.cs}, runway ${v.rwy}, cleared for take off, ${v.wind}.`, (v) => `${v.cs}, ${TN}, ${v.wind}, runway ${v.rwy}, cleared take off.`],
  tkoAgain: [(v) => `${v.cs}, you are cleared for take off runway ${v.rwy}.`, (v) => `${v.cs}, affirm, cleared take off ${v.rwy}, ${v.wind}.`],
  notCleared: [(v) => `${v.cs}, stop immediately, I say again, stop immediately, you are not cleared for take off!`, (v) => `${v.cs}, stop, stop, stop, no take off clearance!`],
  toDep: [(v) => `${v.cs}, contact ${DN} ${v.dep}, ${v.bye}.`, (v) => `${v.cs}, airborne at ${v.hhmm}, contact Departure ${v.dep}.`, (v) => `${v.cs}, Departure on ${v.dep}, ${v.bye}.`],
  withDep: [(v) => `${v.cs}, you should be with Departure on ${v.dep}.`, (v) => `${v.cs}, contact Departure ${v.dep}, good day.`],
  reject: [(v) => `${v.cs}, roger, hold position, report when able to vacate.`, (v) => `${v.cs}, copied, stop on the runway, advise intentions.`, (v) => `${v.cs}, roger, emergency services available, report your intentions.`],
  arrival: [(v) => `${v.cs}, ${GN}, taxi to ${v.stand} via ${v.route}.`, (v) => `${v.cs}, welcome to ${PLACE.city}, taxi ${v.stand}, via ${v.route}.`, (v) => `${v.cs}, taxi via ${v.route} to ${v.stand}, give way to the A three twenty on your left.`],
  returnStand: [(v) => `${v.cs}, roger, taxi back to ${v.stand} via ${v.route}, advise if you need assistance.`, (v) => `${v.cs}, approved, return to ${v.stand} via ${v.route}.`],
  mayday: [(v) => `${v.cs}, roger mayday, ${v.stn}, emergency services alerted, runway ${v.rwy} available, ${v.wind}.`, (v) => `${v.cs}, mayday acknowledged, all traffic on this frequency stand by, emergency services on the way.`],
  pushHold: [(v) => `${v.cs}, hold position, the ${v.w} is ${v.what} behind you, I'll call you.`, (v) => `${v.cs}, standby for push, ${v.w} ${v.what} behind you.`],
  offGate: [(v) => `${v.cs}, you are already off the ${US ? 'gate' : 'stand'}, report ready for taxi.`],
  taxiFollow: [(v) => `${v.head}${v.route}${v.hs}, you are number ${v.n}, follow the ${v.w} ahead.`, (v) => `${v.head}${v.route}${v.hs}, number ${v.n} for departure behind the ${v.w}.`],
  taxiGive: [(v) => `${v.cs}, first give way to the ${v.w} ${v.side}, then ${v.tail}${v.route}${v.hs}.`],
  noRoute: [(v) => `${v.cs}, unable, there is no taxi route to runway ${v.rwy} from your position, say another runway.`],
  hold: [(v) => `${v.cs}, ${TN}, hold short of runway ${v.rwy}, ${v.why}.`, (v) => `${v.cs}, hold short runway ${v.rwy}, ${v.why}.`, (v) => `${v.cs}, ${v.why}, hold short runway ${v.rwy}, I'll call you.`],
  notThere: [(v) => `${v.cs}, roger, continue to ${HP} ${v.rwy}${v.num}, report holding short.`, (v) => `${v.cs}, you still have some taxi to go, continue to runway ${v.rwy}${v.num}.`],
  tkoNow: [(v) => `${v.cs}, ${v.wind}, runway ${v.rwy}, cleared for take off, no delay, traffic ${v.mi} final.`, (v) => `${v.cs}, runway ${v.rwy}, cleared for immediate take off, ${v.wind}, landing traffic at ${v.mi}.`],
  luwWhy: [(v) => `${v.cs}, runway ${v.rwy}, line up and wait, ${v.why}.`, (v) => `${v.cs}, line up and wait runway ${v.rwy}, ${v.why}.`],
  waitLined: [(v) => `${v.cs}, hold in position, ${v.why}.`, (v) => `${v.cs}, standby on the runway, ${v.why}.`],
  roll: [(v) => `${v.cs}, you are cleared for take off, advise if unable.`, (v) => `${v.cs}, confirm rolling? You have take off clearance.`],
  crossOk: [(v) => `${v.cs}, cross runway ${v.x}.`, (v) => `${v.cs}, cross runway ${v.x}, no delay.`],
  crossHold: [(v) => `${v.cs}, hold short of runway ${v.x}, ${v.why}.`, (v) => `${v.cs}, ${v.why}, hold short runway ${v.x}.`],
  crossNone: [(v) => `${v.cs}, no runway crossing on your route, continue via ${v.route}.`],
  incursion: [(v) => `${v.cs}, stop! Hold position, you are entering runway ${v.x} without clearance!`, (v) => `${v.cs}, hold position immediately, you are not cleared onto runway ${v.x}!`],
  wrongTurn: [(v) => `${v.cs}, you have left your route, you are on ${v.on}. New routing, taxi via ${v.route}${v.hs}.`, (v) => `${v.cs}, that was a wrong turn, you are on ${v.on}, continue via ${v.route}${v.hs}.`],
  giveWay: [(v) => `${v.cs}, give way to the ${v.w} ${v.side}, then continue.`, (v) => `${v.cs}, hold position, traffic ${v.side}, a ${v.w}, let him pass.`],
  carryOn: [(v) => `${v.cs}, traffic has passed, continue taxi.`, (v) => `${v.cs}, continue, traffic is clear.`],
  xpdr: [(v) => `${v.cs}, I am not receiving your transponder, squawk ${v.sq}.`, (v) => `${v.cs}, check your transponder, no reply on radar, squawk ${v.sq}.`],
  xpdrWrong: [(v) => `${v.cs}, I have you squawking ${v.now}, your code is ${v.sq}.`, (v) => `${v.cs}, recycle transponder, squawk ${v.sq}, you are showing ${v.now}.`],
  rwyBad: [(v) => `${v.cs}, unable runway ${v.want}, ${v.why}. Expect ${v.rwy}.`, (v) => `${v.cs}, negative ${v.want}, ${v.why}, runway ${v.rwy} is available.`],
  rwyGood: [(v) => `${v.cs}, runway ${v.rwy} approved${v.note}.`, (v) => `${v.cs}, roger, expect runway ${v.rwy}${v.note}.`],
  rwySame: [(v) => `${v.cs}, affirm, runway ${v.rwy} is your runway.`],
  whyNot: [(v) => `${v.cs}, ${v.why}.`],
  noWait: [(v) => `${v.cs}, no delay for you, ${v.now}.`, (v) => `${v.cs}, nothing in your way, ${v.now}.`],
  delay: [(v) => `${v.cs}, about ${v.min}, you are number ${v.n}, ${v.why}.`, (v) => `${v.cs}, expect ${v.min}, number ${v.n}, ${v.why}.`],
  seen: [(v) => `${v.cs}, that is a ${v.w}, ${v.what}, ${v.dist} ${v.side}.`, (v) => `${v.cs}, ${v.side} ${v.dist}, a ${v.w}, ${v.what}.`],
  noTraffic: [(v) => `${v.cs}, no traffic ${v.side || 'close to you'}.`, (v) => `${v.cs}, nothing ${v.side || 'near you'} at the moment.`],
  where: [(v) => `${v.cs}, I see you on ${v.on}, facing ${v.face}.`, (v) => `${v.cs}, you are on ${v.on}, heading ${v.face}.`],
  turn: [(v) => `${v.cs}, in ${v.dist} ${v.turn} on ${v.tw}${v.then}.`, (v) => `${v.cs}, continue, ${v.turn} on ${v.tw} in ${v.dist}${v.then}.`],
  lastTurn: [(v) => `${v.cs}, stay on this taxiway to the end, ${v.where}.`],
  braking: [(v) => `${v.cs}, runway ${v.rwy} is ${v.sfc}, braking action ${v.br}.`],
  windOnly: [(v) => `${v.cs}, ${v.wind}.`, (v) => `${v.cs}, ${v.wind}, runway ${v.rwy}.`],
  landOk: [(v) => `${v.cs}, ${v.wind}, runway ${v.rwy}, cleared to land.`, (v) => `${v.cs}, runway ${v.rwy}, cleared to land, ${v.wind}.`],
  cont: [(v) => `${v.cs}, ${TN}, continue approach runway ${v.rwy}, number ${v.n}, ${v.why}.`, (v) => `${v.cs}, continue approach, ${v.why}, number ${v.n}.`],
  landFar: [(v) => `${v.cs}, ${TN}, runway ${v.rwy}, number ${v.n}, ${v.wind}, continue approach.`],
  goAroundCmd: [(v) => `${v.cs}, go around, I say again, go around, ${v.why}. Fly runway heading, climb and maintain ${v.alt}.`],
  goAroundAck: [(v) => `${v.cs}, roger, going around, fly runway heading, climb and maintain ${v.alt}, contact ${APP} ${v.depf}.`],
  vacate: [(v) => `${v.cs}, welcome to ${PLACE.city}, vacate when able, then contact Ground ${v.gnd}.`, (v) => `${v.cs}, take the next exit, contact Ground ${v.gnd} when vacated.`],
  exitAt: [(v) => `${v.cs}, ${v.verb} ${v.dir} ${v.x} when able.`, (v) => `${v.cs}, welcome to ${PLACE.city}, ${v.verb} ${v.dir} ${v.x}.`],
  exitNext: [(v) => `${v.cs}, no problem, take the next ${v.dir}, ${v.x}.`, (v) => `${v.cs}, roger, continue, ${v.verb} ${v.dir} ${v.x}.`],
  offRwy: [(v) => `${v.cs}, contact Ground ${v.gnd} when clear of the runway.`, (v) => `${v.cs}, Ground ${v.gnd} when vacated, ${v.bye}.`],
  badLanding: [(v) => `${v.cs}, you landed without clearance. Vacate the runway and contact Ground ${v.gnd}.`],
  radar: [(v) => `${v.cs}, ${v.stn}, radar contact, climb and maintain ${v.alt}.`, (v) => `${v.cs}, ${v.stn}, identified, passing ${v.at}, climb and maintain ${v.alt}.`],
  radarIn: [(v) => `${v.cs}, ${v.stn}, radar contact, ${v.mi} ${v.dir} of the field at ${v.at}, say intentions.`],
  onVec: [(v) => `${v.cs}, ${v.stn}, radar contact, continue heading ${v.h}, maintain ${v.alt}, vectors I L S runway ${v.rwy}.`],
  isNow: [(v) => `${v.cs}, ${v.now}.`],
  offHdg: [(v) => `${v.cs}, I show you heading ${v.h}, ${v.what}.`],
  offAlt: [(v) => `${v.cs}, I show you at ${v.at}, ${v.verb} and maintain ${v.alt}.`],
  lowAlt: [(v) => `${v.cs}, low altitude alert, check your altitude immediately, ${PR} ${v.qnh}.`],
  offLoc: [(v) => `${v.cs}, you are off the localizer, approach clearance cancelled, ${v.what}, vectors for another I L S.`],
  toApp: [(v) => `${v.cs}, contact ${APP} ${v.depf} for the approach, they have your request.`],
  handoff: [(v) => `${v.cs}, contact ${v.next} ${v.f}, good day.`],
  passOn: [(v) => `${v.cs}, roger, ${v.city} Approach has your request, expect the hand off in ${v.mi}.`],
  noAppr: [(v) => `${v.cs}, unable, there is no approach control at ${v.city}, continue own navigation.`],
  pilotD: [(v) => `${v.cs}, descend at pilot's discretion, maintain ${v.lv}, ${v.city} is ${v.mi} ahead.`],
  dist: [(v) => `${v.cs}, ${v.what}${/\?$/.test(v.what) ? '' : '.'}`],
  seq: [(v) => `${v.cs}, number ${v.n} for runway ${v.rwy}${v.behind}, ${v.mi} to run, about ${v.min}.`],
  minAlt: [(v) => `${v.cs}, unable, the minimum altitude here is ${v.alt}.`],
  lvl: [(v) => `${v.cs}, ${v.verb} and maintain ${v.lv}.`, (v) => `${v.cs}, ${v.verb} ${v.lv}.`],
  hdgOk: [(v) => `${v.cs}, approved, ${v.what}.`, (v) => `${v.cs}, roger, ${v.what} approved.`],
  vecStart: [(v) => `${v.cs}, ${v.contact}${v.what}, vectors I L S runway ${v.rwy}, ${PR} ${v.qnh}.`, (v) => `${v.cs}, ${v.contact}expect the I L S runway ${v.rwy}, ${v.what}, ${PR} ${v.qnh}.`],
  vec: [(v) => `${v.cs}, ${v.what}.`],
  ilsOk: [(v) => `${v.cs}, ${v.mi} from touchdown, ${v.what}, maintain ${v.alt} until established on the localizer, cleared I L S runway ${v.rwy} approach.`],
  toTwrAir: [(v) => `${v.cs}, contact Tower ${v.twr}.`, (v) => `${v.cs}, ${v.mi} from touchdown, contact Tower ${v.twr}.`],
  onGround: [(v) => `${v.cs}, I show you on the ground, contact Ground ${v.gnd}.`],
  ok: [(v) => `${v.cs}, roger.`, (v) => `${v.cs}, copied.`],
  unableAck: [(v) => `${v.cs}, roger, say your intentions.`, (v) => `${v.cs}, copied, what would you like instead?`],
  small: [(v) => `${v.cs}, good ${v.tod}, ${v.busy}.`],
  bye: [(v) => `${v.cs}, ${v.bye}.`, (v) => `${US ? 'So long' : 'Namaste'}, ${v.cs}.`, (v) => `${v.cs}, good day, safe flight.`],
};

export class AtcBrain {
  constructor(gen, ctl) {
    this.gen = gen; this.ctl = ctl; this.c = {};   // ctl: what the controllers see; c: the latest facts about you
    try { this.f = JSON.parse(sessionStorage.getItem(STORE) || 'null'); } catch { this.f = null; }
    this.f ||= this.fresh();
  }
  fresh() {
    const g = this.gen.f;
    return { seed: (Math.random() * 2 ** 31) | 0, cs: null, phase: 'new', dest: null, rwy: pick(DEP), used: {}, count: {}, pending: null, last: null, timers: [], qnh: g.qnh, atis: g.atis, temp: int(18, 30), vis: US ? pick(['10', '10', '7', '5']) : pick(['6', '8', '10', '5']) };
  }
  run(fn) {
    const f = this.f, r = () => { let t = (f.seed = (f.seed + 0x6D2B79F5) | 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    RNG = r; setRng(r);
    try { return fn(); } finally { RNG = Math.random; setRng(null); }
  }
  // on the approach frequency: Departure on the way out, Approach on the way in
  arriving() { const f = this.f; return !!(f.arrv || f.req || ['vector', 'inbound', 'final', 'land'].includes(f.phase)); }
  stnName(stn) { return stn === 'approach' && this.arriving() ? APP : STATION[stn]; }
  save() { try { sessionStorage.setItem(STORE, JSON.stringify(this.f)); } catch { /* storage unavailable */ } }
  reset() { this.f = this.fresh(); this.save(); }
  // the flight log: everything said to you and by you, on every frequency; it goes with you to the next airport. ai: the
  // language model has this line in its own conversation already
  log(who, stn, text, ai = false) { const M = (this.f.mem ||= { n: 0, log: [] }), e = { n: ++M.n, who, stn, text: plain(text).slice(0, 220), ai }; M.log.push(e); if (M.log.length > 40) M.log.shift(); this.save(); return e; }
  get callsign() { return this.f.cs ? this.f.cs.display : null; }
  // words this flight makes likely: the recogniser hears them more readily (it is never limited to them)
  contextWords() {
    const f = this.f, w = new Set([NM, ...PLACE.ground.toLowerCase().split(' '), 'ground', 'tower']);
    const add = (t) => { for (const x of plain(String(t || '')).toLowerCase().replace(/[^a-z' ]/g, ' ').split(/\s+/)) if (x) w.add(x); };
    if (f.cs) add(f.cs.say); add(f.dest); add(f.sidSay); add(f.alt); if (f.sq) add(dig(f.sq)); if (f.rwy) add(rwy(f.rwy)); if (f.qnh) add(dig(f.qnh)); add(f.atis);
    return [...w];
  }

  // never the same wording twice in a row for the same message
  line(key, v) {
    const b = BANK[key], last = this.f.used[key]; let i = Math.floor(R() * b.length);
    if (b.length > 1 && i === last) i = (i + 1 + Math.floor(R() * (b.length - 1))) % b.length;
    this.f.used[key] = i; this.f.last = { key, v }; return b[i](v);
  }
  vars(stn, extra = {}) {
    const f = this.f, d = new Date(), g = this.gen;
    return { cs: f.cs?.say || 'Station calling', stn: this.stnName(stn), tod: f.greet && f.greet !== 'namaste' && f.greet !== 'day' ? f.greet : d.getHours() < 12 ? 'morning' : d.getHours() < 17 ? 'afternoon' : 'evening',
      rwy: rwy(f.rwy), qnh: dig(f.qnh), atis: S(f.atis), temp: dig(f.temp), vis: dig(f.vis), wind: this.ctl.wind(), hhmm: dig(String(d.getUTCHours()).padStart(2, '0') + String(d.getUTCMinutes()).padStart(2, '0')),
      twr: freq(TOWER), gnd: freq(GROUND), dep: freq(DEPARTURE), depf: freq(DEPARTURE), bye: pick(['good day', BYE2]), next: '', hi: f.greet === 'namaste' ? 'namaste, ' : f.greet ? `good ${f.greet === 'day' ? 'day' : f.greet}, ` : '', ...extra };
  }

  setCs(c) {
    const words = c.name.split(' ').map((w) => SPOKEN[w] || w[0].toUpperCase() + w.slice(1)).join(' '), n = c.num ? ' ' : '';
    this.f.cs = { display: words + n + c.num.toUpperCase(), say: S(words) + n + (c.num ? c.num.split(' ').map((p) => (/^\d+$/.test(p) ? dig(p) : S(p[0].toUpperCase() + p.slice(1)))).join(' ') : ''), num: c.num };
  }
  intentOf(t) { const k = INTENTS.find(([, re]) => re.test(t))?.[0]; return PLAIN.has(k) ? k : null; }
  setName(t) { const c = parseCallsign(t); if (!c) return false; this.setCs(c); return true; }
  // "change my callsign to Indigo 245", "call me Maverick", or simply calling in as somebody else -> { say }, or null when it is about something else
  rename(raw) {
    const f = this.f, r = String(raw).toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/'/g, '').replace(/\s+/g, ' ').trim(), asked = f.askCs; f.askCs = false; let m, tail = null, loose = false;
    if (/\b(what|whats|which|say|confirm|remember|know|forgot)\b.*\bcall ?sign/.test(r)) return f.cs ? { say: `Your callsign is ${f.cs.say}.` } : null;
    if ((m = r.match(/\b(?:to|as)\s+(.+?)\s+call ?signs?\b/)) || (m = r.match(/\bcall ?signs?\b\s*(?:(?:should be|will be|to|is|as|now|be|into|from now on)\s+)*(.*)$/)) || (m = r.match(/\bcall (?:me|us)\s+(?:as\s+)?(?!back|later|when|if|at|in|again|on|a\b|the\b)(.+)$/))) { tail = m[1]; loose = true; }
    else if (m = r.match(/^(?:\w+ )?(?:ground|tower|departure|approach)\s+(?:this is\s+)?(.+)$/) || r.match(/\b(?:this is|we are now|we re now|i am now|im now)\s+(.+)$/)) tail = m[1];
    else if (asked) { tail = r; loose = true; } else return null;
    tail = tail.replace(/\b(please|pls|ok|okay|from now on|thanks|thank you|bro|now|instead|man|yaar|only)\b/g, ' ').replace(/\s+/g, ' ').trim();
    const t = understand(tail) || '', w = t.split(' ').filter(Boolean), i = w.findIndex((x) => /^\d{1,5}[a-z]?$/.test(x)); let c = null;
    if (i > 0 && i < 4 && (loose || (/\d{2}/.test(w[i]) && !w.slice(0, i).some((x) => STOP.test(x) || /^(way|level|heading|squawk|to|feet|seat)$/.test(x))))) c = { name: w.slice(0, i).join(' '), num: w[i].replace(/^(\d+)([a-z])$/, '$1 $2') };
    else if (loose && i < 0 && tail && tail.split(' ').length < 4 && !/^(it|that|this|change|new|different|another|my|something)\b/.test(tail)) c = { name: tail, num: '' };
    if (!c) { if (loose && /\b(change|new|different|another|set|update|switch|want)\b/.test(r)) { f.askCs = true; return { say: 'Say the new callsign.' }; } return null; }
    const was = f.cs?.display, had = f.cs && !f.cs.guess; this.setCs(c); if (this.f.cs.display === was) return loose ? { say: `${this.f.cs.say}, that is what I have for you.` } : null;
    this.save(); return loose ? { say: `${this.f.cs.say}, roger, callsign changed.`, changed: true } : had ? { changed: true } : null;
  }
  // the smart ATC does not insist on a callsign: "Airbus 320" until you give one
  name(t) { const f = this.f, c = (!f.cs || f.cs.guess) && parseCallsign(t), ok = c && /\d{2}/.test(c.num) && !/\b(runway|way|gate|heading|squawk|level|to|feet|taxiway|the|of|is|at|left|right|seat)\b/.test(c.name); if (ok) this.setName(t); else if (!f.cs) { this.setName('airbus 320'); f.cs.guess = true; } }
  // the pilot's call -> {say, after?} ; ctx: live aircraft facts
  handle(raw, stn, ctx, dry = false) { this.c = ctx; return this.run(() => this.handle0(raw, stn, ctx, dry)); }
  as(intent, raw, stn, ctx) { this.c = ctx; return this.run(() => { const f = this.f; if (f.pending) this.accept(f.pending); f.stn = stn; const out = (H[intent] || H.unknown).call(this, understand(raw) || '', stn, ctx); this.save(); return out; }); }
  // what that call would be told, without anything changing: facts for the language model
  peek(intent, raw, stn, ctx) { const was = this.f; this.f = JSON.parse(JSON.stringify(was)); this.c = ctx; try { return this.run(() => (H[intent] || H.unknown).call(this, understand(raw) || '', stn, ctx))?.say || ''; } catch { return ''; } finally { this.f = was; } }
  handle0(raw, stn, ctx, dry) {
    const t = understand(raw); const f = this.f;
    if (!t) return null;
    const gm = t.match(/\bgood (morning|afternoon|evening|day)\b|\bnamaste\b/); if (gm) f.greet = gm[1] || 'namaste';
    if (!dry) { const n = this.rename(raw); if (n?.say) return n; }
    if (!f.cs && !this.setName(t)) return { say: this.line('noCallsign', {}) };   // first call of the flight: the callsign is whatever the pilot says
    if (!dry) f.stn = stn;
    let intent = (f.pending && this.isReadback(t, stn)) ? 'readback' : (INTENTS.find(([, re]) => re.test(t))?.[0] || null);
    if (!intent) intent = this.guess(t, stn);
    f.count[intent] = (f.count[intent] || 0) + 1;
    const out = (H[intent] || H.unknown).call(this, t, stn, ctx);
    if (!dry) this.save(); return out;
  }

  // The replies the pilot most likely needs next, worked out on a copy of the flight (nothing changes): the radio voices
  // them while the frequency is quiet, so the real answer plays at once. Most likely first.
  predict(stn, ctx) {
    const f = this.f, tries = [], G = stn === 'ground';
    if (!f.cs) tries.push(['h', `${GN.split(' ')[0].toLowerCase()} ${stn} indigo 1 radio check`], ['h', `${GN.split(' ')[0].toLowerCase()} ${stn} indigo 1`]);   // first call: everything after the callsign
    else {
    if (f.pending) tries.push(['h', this.goodReadback()]);
    if (G) {
      if (!f.clr) { tries.push(['h', 'request clearance to ' + (f.dest || (US ? 'boston' : 'mumbai')).toLowerCase()]); if (!f.dest) tries.push(['h', 'request clearance']); }
      else if (!f.pushOk) tries.push(['h', 'request pushback'], ['h', 'request startup']);
      else if (!f.taxiOk) tries.push(['h', 'request taxi']);
    } else tries.push(['h', f.phase === 'luw' ? 'lined up ready' : US ? 'holding short ready' : 'holding point ready for departure']);
    tries.push(['h', GN.split(' ')[0].toLowerCase() + ' ' + stn + ' ' + f.cs.say.toLowerCase()], ['h', 'radio check'], ['h', 'say again']);
    }
    const out = [];
    for (const [k, v] of tries) {
      const saved = this.f; this.f = JSON.parse(JSON.stringify(saved));
      try { const r = this.handle(v, stn, ctx, true); if (r?.say) out.push(r.say); } catch { /* a guess that does not apply */ } finally { this.f = saved; }
    }
    return [...new Set(out)];
  }
  goodReadback() {
    const p = this.f.pending;
    return p.keys.map((k) => (k.item === 'squawk' ? 'squawk ' + k.val : k.item.includes('runway') ? 'runway ' + k.val.slice(0, 2) : k.item === 'direction' ? 'facing ' + k.val : String(k.val).toLowerCase())).join(' ') + ' ' + plain(this.f.cs?.say || '').toLowerCase();
  }

  // no clear request: use where the flight is to work out what the pilot most likely means
  guess(t, stn) {
    if (stn === 'approach') return 'contact';
    const f = this.f, ready = /\b(ready|request|requesting|looking for|we would like|like to)\b/.test(t);
    if (ready) {
      if (stn === 'tower') return f.phase === 'luw' ? 'linedUp' : 'readyDep';
      if (!f.clr) return 'clearance'; if (!f.pushOk) return 'push'; if (!f.taxiOk) return 'taxi'; return 'taxi';
    }
    if (f.askedDest && cityIn(t)) return 'clearance';
    if (parseCallsign(t) || t.split(' ').length <= 7) return 'contact';
    return 'unknown';
  }

  // readbacks: the pilot repeats the instruction's numbers / key words
  isReadback(t, stn = null) {
    const to = { [TOWER]: 'tower', [GROUND]: 'ground', [DEPARTURE]: 'approach' }; if (this.f.pending?.kind === 'freq' && stn && stn === to[this.f.pending.keys[0].val]) { this.accept(this.f.pending); return false; }
    if (/\b(mayday|pan pan|reject(ing)?|abort(ing)?|stopping|going around|emergency)\b/.test(t)) return false;   // urgent calls always come first
    const p = this.f.pending, own = this.f.cs?.num?.split(' ')[0];
    const nums = numbers(t).filter((n) => n !== own);   // the callsign's own digits are not a readback
    if (QUESTION.test(t)) return false;   // a question is a question, even with an instruction still to be read back
    if (/\b(request|requesting)\b/.test(t)) { this.accept(p); return false; }
    if (p.keys.some((k) => new RegExp(k.src).test(t))) return true;
    if (/\b(request|requesting|ready|radio check|say again|mayday|pushback|taxi|startup|takeoff|lined|qnh|weather|time check)\b/.test(t)) {
      // the pilot moved on: the instruction counts as copied (a strict controller would insist; this one is kind)
      this.accept(p); return false;
    }
    return nums.length > 0 || /\b(wilco|roger|copied|copy)\b/.test(t);
  }
  accept(p) { const f = this.f; f.pending = null; f.rbTries = 0; if (p.kind === 'clearance') { f.clr = true; if (f.phase === 'new') f.phase = 'cleared'; } if (p.kind === 'freq' && f.phase === 'handoff') f.phase = 'tower'; }
  expect(kind, keys, next = '') { this.f.pending = { kind, keys: keys.map(([item, val, re, hard]) => ({ item, val, re: new RegExp(re), src: re, hard })), next }; }
  checkReadback(t) {
    const p = this.f.pending; const keys = p.keys.map((k) => ({ ...k, re: new RegExp(k.src) }));
    const own = this.f.cs?.num?.split(' ')[0], all = numbers(t).filter((n) => n !== own);
    for (const k of keys) { const nums = k.item === 'heading' ? all.filter((n) => +n <= 360) : k.item === 'altitude' ? all.filter((n) => +n % 100 === 0 && +n >= 1000) : all;
      if (k.item === 'direction') { if (new RegExp(`\\bfac(?:e|ing) (?:to )?(?:the )?${OPP[k.val]}\\b|\\btail ${k.val}\\b`).test(t)) return { wrong: k }; continue; }
      if (k.hard === 'num' && /^\d+[LRC]$/.test(k.val)) { const m = t.match(new RegExp(`\\b0?${parseInt(k.val)} ?(left|right|center|centre)\\b`)); if (m && m[1][0].toUpperCase() !== k.val.slice(-1)) return { wrong: k }; }
      if (k.re.test(t)) continue;
      if (k.hard === 'num') {   // a different number where this one belongs: wrong
        const want = k.val.replace(/\D/g, ''), diff = (n) => [...n].filter((ch, i) => ch !== want[i]).length;
        if (want.length === 4 && nums.some((n) => n.length === 4 && diff(n) <= 1)) continue;   // one digit misheard in a squawk: fine
        const near = nums.find((n) => n.length === want.length && n !== want);
        if (near) return { wrong: k };
      }
      if (k.hard) return { missing: k };
    }
    return { ok: true };
  }

  schedule(ms, stn, fn) { this.f.timers.push({ at: Date.now() + ms, stn, fn }); }

  // ------------------------------------------------------------------ where you are on your cleared taxi route
  path() { const r = this.f.rt; if (!r) return null; if (this._pid !== r.id) { this._pid = r.id; this._path = new Path(r.pts); } return this._path; }
  along() { const P = this.path(); if (!P) return null; const s = P.nearest(this.c.p); return { s, off: dist(P.at(s), this.c.p), left: this.f.rt.holdS - s }; }
  R() { return runway(this.f.rwy); }
  // you on a runway? -> { r, d, s }
  // runways so close together that there is no room to stop between them are crossed in one go: all free, or hold before the first
  crossGroup(k) { const L = this.f.rt.cross, G = [k]; let end = k.clear; for (const q of L.slice(L.indexOf(k) + 1)) { if (q.hold > end + 45) break; G.push(q); end = Math.max(end, q.clear); } return G; }
  crossUser(k) { for (const q of this.crossGroup(k)) { const u = this.ctl.user(runway(q.end), 5200); if (u) return u; } return null; }
  crossOpen(k) { const G = this.crossGroup(k); for (const q of G) q.ok = true; return [...new Set(G.map((q) => q.end))].map((e) => rwy(e)).join(' and '); }
  onRwy(margin = 0) { for (const r of RUNWAYS) { const [s, d] = r.S(this.c.p); if (s > -150 && s < r.len + 150 && Math.abs(d) < r.w / 2 + margin) return { r, s, d }; } return null; }
  // distance to the threshold of your landing runway, and how far off its centreline
  final(end = this.f.rwy) { const E = runwayEnd(end), [s, d] = E.r.S(this.c.p); return { D: (E.sThr - s) * E.dir, y: d, E }; }
  routeSay(rt) { return rt.names.length ? rt.names.map(twy).join(', ') : 'the apron'; }
  hs(rt) { const x = rt.cross.find((k) => !k.ok); return x ? `, hold short of runway ${rwy(x.end)}` : ''; }

  // the departure decision, from the traffic as it is now -> { act: 'tko' | 'now' | 'luw' | 'hold', why, a }
  decide(lined = false) {
    const c = this.ctl, r = this.R(), f = this.f, fin = c.finals(r)[0], since = c.sinceDep(r), u = c.user(r, lined ? 0 : 4600);
    if (!lined) { const t = c.sim.t - (f.readyT ?? c.sim.t), W = c.waiting(r, t); if (W.length && !f.prio && !f.first) return { act: 'hold', why: `number ${dig(W.length + 1)}, the ${c.who(W[0])} is ahead of you`, a: W[0], n: W.length + 1 }; }
    if (u) { const why = c.reason(u, f.rwy); if (!lined && ['takeoff'].includes(u.state) && !(fin && fin.d < 9000)) return { act: 'luw', why, a: u }; return { act: 'hold', why, a: u }; }
    if (since < 55) { const why = 'wake turbulence, the departure ahead has just left'; if (!lined && fin && fin.d < 9000) return { act: 'hold', why, sec: 55 - since }; return { act: 'luw', why, sec: 55 - since }; }
    if (!lined && fin && fin.d < 5200) return { act: 'hold', why: c.reason(fin, f.rwy), a: fin };
    if (fin && fin.d < 9000) return { act: 'now', mi: miles(fin.d), a: fin };
    return { act: 'tko' };
  }
  giveTko(d) {
    const f = this.f; f.phase = 'takeoff'; f.gave = null; f.res = this.R().id; f.tkoT = Date.now(); f.toHeld = 0;
    this.expect('tko', [['runway', f.rwy, RW(f.rwy), 'num'], ['take-off clearance', 'cleared', '\\bcleared\\b|\\btakeoff\\b', false]]);
    return { say: this.line(d.act === 'now' ? 'tkoNow' : 'tko', this.vars('tower', { mi: d.mi })) };
  }
  giveLuw(d) { const f = this.f; f.phase = 'luw'; f.gave = null; f.res = this.R().id; f.luwT = Date.now(); this.expect('luw', [['runway', f.rwy, RW(f.rwy), 'num']]); return { say: this.line(d.why ? 'luwWhy' : 'luw', this.vars('tower', { why: d.why })) }; }
  giveHold(d) { const f = this.f, was = f.phase; f.phase = 'holdShort'; if (f.res === this.R().id) f.res = null; if (was !== 'holdShort') this.expect('holdShort', [['hold short', 'hold', '\\bhold|\\bshort', false]]); return { say: this.line('hold', this.vars('tower', { why: d.why })) }; }
  depart() { const d = this.decide(); return d.act === 'hold' ? this.giveHold(d) : d.act === 'luw' ? this.giveLuw(d) : this.giveTko(d); }

  // landing: cleared as soon as nobody else has the runway or is due on it first
  landing() {
    const c = this.ctl, f = this.f, { D, E } = this.final(), first = c.finals(E.r).filter((o) => o.d < D - 300 || o.E.end !== E.end), u = c.user(E.r, 0);
    if (first.length) return { ok: false, n: first.length + 1, why: c.reason(first[first.length - 1], f.rwy) };
    if (u) return { ok: false, n: 1, why: c.reason(u, f.rwy) };
    return { ok: true, n: 1, D };
  }
  clearLand() { const f = this.f; f.phase = 'land'; f.res = this.R().id; this.expect('land', [['runway', f.rwy, RW(f.rwy), 'num']]); return { say: this.line('landOk', this.vars('tower')) }; }

  // a taxi route from where you are now; say: the instruction
  giveTaxi(end, via = {}) {
    const f = this.f, c = this.ctl, p = this.c.p, rt = c.taxiTo(p, this.c.hdg, end, via); if (!rt) return { say: this.line('noRoute', this.vars('ground', { rwy: rwy(end) })) };
    f.rwy = end; f.rt = rt; f.taxiOk = true; f.phase = 'taxi'; f.gave = null; f.off = 0;
    if (rt.cross[0]) rt.cross[0].told = true; const route = this.routeSay(rt); f.route = route; const hs = this.hs(rt), x = rt.cross[0], v = this.vars('ground', { route, hs });
    this.expect('taxi', [['runway', end, RW(end) + '|\\bholding\\b|\\btaxi\\b|\\bvia\\b', false], ...(x ? [['hold short', 'runway ' + rwy(x.end), '\\bshort\\b', true]] : [])]);
    const head = US ? `${v.cs}, runway ${v.rwy}, taxi via ` : `${v.cs}, taxi to ${HP} ${v.rwy} via `, tail = US ? `runway ${v.rwy}, taxi via ` : `taxi to ${HP} ${v.rwy} via `;
    const cf = c.conflict(this.path(), 0, 5), A = c.aheadFor(this.R(), rt.holdS);
    if (cf) { f.gave = { id: cf.a.id, t: Date.now() }; return { say: this.line('taxiGive', { ...v, w: c.who(cf.a), side: c.side(p, this.c.hdg, cf.a.m), tail }) }; }
    if (A.length && A.some((a) => dist(a.m, p) < 1200)) return { say: this.line('taxiFollow', { ...v, head, n: dig(A.length + 1), w: c.who(A[A.length - 1]) }) };
    return { say: this.line('taxi', v) };
  }
  taxiIn(line = 'arrival') {
    const f = this.f, c = this.ctl, st = c.freeStand(this.c.p), rt = c.taxiToStand(this.c.p, this.c.hdg, st.id); if (!rt) { f.stand = this.gen.stand(st.id); return { say: `${f.cs?.say || 'Station calling'}, taxi to ${f.stand} at your own discretion, no traffic on your way.` }; }
    f.rt = rt; f.phase = 'taxiIn'; f.res = null; f.gave = null; f.stand = this.gen.stand(st.id); f.route = this.routeSay(rt); const x = rt.cross[0]; if (x) x.told = true;
    this.expect('stand', [['stand', f.stand, `\\bstand\\b|\\bgate\\b|\\bbay\\b|\\bvia\\b`, false], ...(x ? [['hold short', 'runway ' + rwy(x.end), '\\bshort\\b', true]] : [])]);
    return { say: this.line(line, this.vars('ground', { stand: f.stand, route: f.route + this.hs(rt) })) };
  }
  // the runway the pilot asked for in this call: { end } to use, { bad, why } if not possible, or null
  asked(t, landing = false, force = !!(this.f.prio || this.f.emg)) {
    const m = t.match(/\b(?:runway )?(\d{1,2}) ?(left|right|center|centre|l|r|c)\b/) || t.match(/\brunway (\d{1,2})\b/); if (!m) return null;
    const side = m[2] ? m[2][0].toUpperCase() : '', end = this.ctl.runwayOf(m[1], side), want = String(m[1]).padStart(2, '0') + side;
    if (!end) return { bad: want, why: `there is no runway ${rwy(want)} here` };
    const j = this.ctl.judge(end, landing, force); if (j.ok) { this.f.against = j.against ? runway(j.end).id : null; this.f.wants = null; return { end: j.end, note: j.note }; } if (j.min) this.f.wants = { end: j.end, landing, t: Date.now() }; return { bad: end, why: j.why };
  }

  // ------------------------------------------------------------------ vectors to final
  // Worked out afresh every few seconds from where you really are. D: metres before the threshold along the approach, q: metres
  // to the right of it. Straight to a 30 degree intercept if that leaves room before the glide slope; else outbound beside the
  // runway, a base leg, then the intercept. Heights step down with the distance still to fly, about 300 ft a mile.
  vector() {
    const f = this.f, { D, y, E } = this.final(f.arr), h = this.c.hdg, n = E.r.n, a = E.hdg * Math.PI / 180, q = y * (n[0] * Math.cos(a) - n[1] * Math.sin(a) > 0 ? 1 : -1), Q = Math.abs(q), s2 = q >= 0 ? 1 : -1, sd = f.side || s2, rec = E.hdg + 180, room = D - 1.73 * Q;
    const to = (d, k) => { const dd = d - D, dq = k - q; return [hdgOf(-dd * Math.sin(a) + dq * Math.cos(a), -dd * Math.cos(a) - dq * Math.sin(a)), Math.hypot(dd, dq)]; };
    let leg, hdg, run, wide = false; const far = f.tight > 0 ? 14000 : f.tight < 0 ? 42000 : 23000;   // where the base leg starts: a short approach, or a long one, when you ask
    if (D > 5000 && Q < 900 && Math.abs(angDiff(h, E.hdg)) < 25) { leg = 'final'; hdg = E.hdg; run = D; }
    else if (room > 9500 || (f.leg === 'join' && D > 9000)) { leg = 'join'; hdg = E.hdg - s2 * 30; run = D + 0.15 * Q; }
    else if (D > far || (f.leg === 'base' && D > far - 4000 && Q > 1500)) { leg = 'base'; hdg = E.hdg - s2 * 90; run = D + Q; }
    else if (Q > 14000 || (D < -20000 && Q >= 6000)) { leg = 'in'; const [g, l] = to(far + 2000, sd * 9000); hdg = g; run = l + far + 11000; }
    else if (D < -20000) { leg = 'in'; const [g, l] = to(0, sd * 9000); hdg = g; run = l + far + 36000; }
    else { leg = 'down'; wide = Q >= (f.wide ? 5000 : 8000) && Math.sign(q) === sd; hdg = wide ? rec : rec - sd * 40; run = far + 2000 - D + far + 11000; }
    hdg = ((Math.round(hdg / 10) * 10 + 719) % 360) + 1;
    // the highest step that still leaves you under the glide slope where you meet it
    const top = (PLACE.elev || 0) + (leg === 'join' || leg === 'final' ? Math.max(9500, room) * 0.0524 * 3.28084 + 60 : (run / 1852) * 300 - 1200), st = [LOW, LOW + 1000, LOW + 3000, LOW + 5000, LOW + 7000, LOW + 9000];
    let alt = st.filter((x) => x <= top).at(-1) ?? LOW; if (this.c.ft < alt - 300) alt = Math.max(LOW, Math.min(alt, Math.floor((this.c.ft + 250) / 1000) * 1000)); if (f.va) alt = Math.min(alt, Math.max(LOW, f.va));
    return { leg, wide, side: leg === 'join' || leg === 'base' ? null : sd, hdg, alt, D, q, run };
  }
  turnSay(to) { const d = angDiff(this.c.hdg, to), H3 = dig(String(to).padStart(3, '0')); return Math.abs(d) < 8 ? `fly heading ${H3}` : `turn ${d < 0 ? 'left' : 'right'} heading ${H3}`; }
  altSay(alt) { const d = this.c.ft - alt; return `${d > 250 ? 'descend and maintain' : d < -250 ? 'climb and maintain' : 'maintain'} ${lvl(alt)}`; }
  // slower as you get closer, said once each
  spdSay(v) { const f = this.f, k = this.c.ias || 0; if (v.run < 30000 && k > 195 && f.spd !== 180) { f.spd = 180; return ', reduce speed to one eight zero knots'; } if (v.run < 75000 && k > 230 && !f.spd) { f.spd = 210; return ', reduce speed to two one zero knots'; } return ''; }
  // a read-back that comes late, after something else was said, is still checked against what you were given
  late(t) { const f = this.f; if (f.phase !== 'vector' || f.pending || !f.vh || !/\b(heading|descend\w*|climb\w*|maintain\w*)\b/.test(t) || /\b(request|requesting|can|could|may|want|need|like)\b/.test(t)) return false; this.expect('vec', this.vecKeys()); return true; }
  vecKeys() { const f = this.f; return [['heading', String(f.vh).padStart(3, '0'), `\\b0?${f.vh}\\b`, 'num'], ['altitude', String(f.va), `\\b${f.va}\\b` + (f.va >= 10000 ? `|level ${f.va / 100}\\b` : ''), 'num']]; }
  give(v) {   // this heading and height are now yours; they are to be read back
    const f = this.f; Object.assign(f, { leg: v.leg, side: v.side ?? f.side, wide: v.wide, vh: v.hdg, va: v.alt, vt: Date.now(), vd: null });
    this.expect('vec', this.vecKeys());
  }
  startVectors(end) {
    const f = this.f, first = !f.radar; Object.assign(f, { visual: false, hd: null, dev: 0, arr: end, rwy: end, phase: 'vector', leg: null, side: null, wide: false, res: null, ils: false, va: null, spd: null, radar: true, req: { kind: 'approach', rwy: end } });
    const v = this.vector(), contact = first ? `${APP}, radar contact, ${nm(Math.hypot(...this.c.p))} ${compass(hdgOf(...this.c.p))} of the field, ` : 'roger, '; this.give(v);
    return { say: this.line('vecStart', this.vars('approach', { contact, what: `${this.turnSay(v.hdg)}, ${this.altSay(v.alt)}${this.spdSay(v)}` })) };
  }
  where() { return H.where.call(this, '', 'approach').say; }
  // number in the landing order for your runway, and who is in front
  seq() { const { D, E } = this.final(this.f.arr || this.f.rwy), L = this.ctl.finals(E.r).filter((o) => o.d < Math.max(D, 0)); return { n: L.length + 1, a: L.at(-1) }; }
  // what you are doing now on the controller's word: for "are we cleared", and for the smart ATC's screen
  nowFull() {
    if (this.c.onGround && this.onRwy() && !['takeoff', 'luw', 'landed', 'new'].includes(this.f.phase)) return `you are on runway ${rwy(this.f.rwy)}, no take off clearance yet, call ready for departure`;
    const f = this.f, r = rwy(f.rwy), rt = f.route ? ` via ${f.route}` : '';
    switch (f.phase) {
      case 'vector': return `you are on vectors for the I L S runway ${rwy(f.arr)}, assigned heading ${dig(String(f.vh).padStart(3, '0'))}, maintain ${lvl(f.va)}` + (f.ils ? `, cleared for the approach` : ', not yet cleared for the approach');
      case 'inbound': return `you are cleared I L S runway ${r} approach`;
      case 'final': { const L = this.landing(); return `not yet cleared to land runway ${r}, number ${dig(L.n)}${L.why ? ', ' + L.why : ''}`; }
      case 'land': return `you are cleared to land runway ${r}`;
      case 'takeoff': return `you are cleared for take off runway ${r}`;
      case 'luw': return `line up and wait runway ${r}, no take off clearance yet`;
      case 'holdShort': return `hold short of runway ${r}`;
      case 'taxi': case 'handoff': case 'tower': return f.rt ? `you are cleared to taxi to runway ${r}${rt}` : `expect runway ${r}`;
      case 'taxiIn': return `you are cleared to taxi to ${f.stand}${rt}`;
      case 'landed': return f.plan?.exit?.name ? `exit ${f.plan.exit.dir} on ${twy(f.plan.exit.name)}, then contact Ground` : 'vacate the runway and contact Ground';
      case 'departed': return f.req ? `your request for the approach${f.req.rwy ? ` runway ${rwy(f.req.rwy)}` : ''} is noted` + (f.up ? `, maintain ${lvl(f.up)}` : '') : f.up ? `maintain ${lvl(f.up)}, own navigation` : 'no instructions, own navigation';
      default: return f.pushOk ? `push back approved, facing ${f.face}` : f.clr ? `you are cleared to ${S(f.dest)}, squawk ${dig(f.sq)}, call for push back` : 'no clearance given yet';
    }
  }

  // ------------------------------------------------------------------ twice a second: the controllers watch, and speak up
  tick(ctx) {
    this.c = ctx; const f = this.f; if (!f.cs || !ctx.p) { this.ctl.sim.ownRes = f.cs ? f.res || null : null; return null; }
    const r = this.run(() => this.watch(Date.now(), ctx)); this.ctl.sim.ownRes = f.res || null;
    this.ctl.sim.ownArr = !ctx.onGround && ['vector', 'inbound', 'final', 'land'].includes(this.f.phase) ? { r: runway(this.f.arr || this.f.rwy).id, run: this.f.phase === 'vector' ? this.vector().run : this.final().D } : null;
    this.clearWay(ctx); if (r) this.save(); return r;
  }
  // the way you are taxiing is kept free of anybody coming towards you (trafficSim.js)
  clearWay(x) {
    const f = this.f, s = this.ctl.sim, now = Date.now(); if (!x.onGround || !f.rt) { if (s.ownWay) s.setOwnWay(null); this._wid = null; return; } const fresh = this._wid !== f.rt.id || s !== this._ws; if (!fresh && now - this._wt < 4000) return;
    this._wid = f.rt.id; this._wt = now; this._ws = s; const P = this.path(), W = []; for (let q = P.nearest(x.p); q < P.len && W.length < 45; q += 26) W.push({ p: P.at(q), h: P.hdg(q) }); if (fresh) s.setOwnWay(W); else s.ownWay = W;
  }
  watch(now, x) {
    const f = this.f, c = this.ctl, say = (stn, key, v) => ({ stn, say: this.line(key, this.vars(stn, v)) }), once = (k, ms) => { f.said ||= {}; if (now - (f.said[k] || 0) < ms) return false; f.said[k] = now; return true; };
    const gs = x.v * 0.5144, GT = f.stn === 'tower' ? 'tower' : 'ground', before = ['new', 'cleared', 'startup', 'push', 'taxi', 'tower', 'handoff', 'holdShort', 'luw'].includes(f.phase);
    // the page was opened again with the flight back at the gate: it starts over with the same callsign
    if (f.rt && !x.gate && (!x.onGround || (once('left', 2000) && ((q) => q && Math.hypot(x.p[0] - q[0], x.p[1] - q[1]) > 60)(STANDS.find((q) => q.id === OWN_STAND)?.stop)))) f.left = true;   // he has really been away from the gate
    if (x.onGround && x.gate && x.v < 1 && ((f.rt && f.left) || ['departed', 'vector', 'inbound', 'final', 'land', 'takeoff', 'luw', 'holdShort'].includes(f.phase)) && !['taxiIn', 'landed'].includes(f.phase)) { const { cs, dest, mem } = f; Object.assign((this.f = this.fresh()), { cs, dest, mem }); return null; }
    if (x.onGround && x.gate && f.phase === 'taxiIn' && x.engines === 0) { const { cs, mem } = f; Object.assign((this.f = this.fresh()), { cs, mem }); return null; }
    // take-off power without a clearance
    if (x.onGround && x.thrustTO && before && !f.stopCalled) { f.stopCalled = true; return say(GT, 'notCleared'); }
    if (!x.thrustTO) f.stopCalled = false;
    if (f.wantPush && once('pushLook', 3000)) { if (!c.pushBlock()) { f.wantPush = false; return { stn: 'ground', ...this.approvePush() }; } }

    const xs = this.arrPlan(x, gs, now); if (xs) return say('tower', xs, { x: twy(f.plan.exit.name), dir: f.plan.exit.dir, verb: US ? 'exit' : 'vacate' });
    if (x.onGround) {
      const on = this.onRwy();
      // onto a runway nobody cleared you for
      if (gs > 1 && gs < 40 && before) for (const r of RUNWAYS) {
        if (f.res === r.id || f.rt?.cross.some((k) => k.id === r.id && k.ok)) continue; const [s, d] = r.S(x.p); if (s < -60 || s > r.len + 60 || Math.abs(d) > HOLD(r) - 22 || Math.abs(d) < r.w / 2) continue;
        const nx = r.S([x.p[0] + Math.sin(x.hdg * Math.PI / 180) * 10, x.p[1] + Math.cos(x.hdg * Math.PI / 180) * 10])[1]; if (Math.abs(nx) < Math.abs(d) - 4 && once('inc' + r.id, 40000)) return say(GT, 'incursion', { x: rwy(c.near(r, x.p)) });
      }
      if (['taxi', 'handoff', 'tower', 'taxiIn'].includes(f.phase) && f.rt) {
        const P = this.path(), a = this.along(), rt = f.rt;
        // off the route
        f.off = a.off > 65 && gs > 1.5 && a.s > 20 ? (f.off || 0) + 0.5 : 0;
        if (f.off > 5 && once('turn', 45000)) {
          const nr = rt.stand ? c.taxiToStand(x.p, x.hdg, rt.stand) : c.taxiTo(x.p, x.hdg, f.rwy);
          if (nr) { f.rt = nr; f.off = 0; f.route = this.routeSay(nr); return say(GT, 'wrongTurn', { on: c.whereAmI(x.p), route: f.route, hs: this.hs(nr) }); }
        }
        // the next runway on the way: across when it is free, else hold short, with the reason
        const k = rt.cross.find((q) => !q.done);
        if (k) { const r = runway(k.end), left = k.hold - a.s;
          if (k.ok) { f.res = r.id; if (a.s > k.clear) { k.done = true; f.res = null; } }
          else if (left < 220) { const u = this.crossUser(k); if (!u) { const x = this.crossOpen(k); f.res = r.id; if (f.pending?.kind === 'crossHold') f.pending = null; this.expect('cross', [['runway', k.end, RW(k.end) + '|\\bcross', false]]); return say(GT, 'crossOk', { x }); } if (!k.told && left < 160) { k.told = true; this.expect('crossHold', [['hold short', 'runway ' + rwy(k.end), '\\bhold|\\bshort', false]]); return say(GT, 'crossHold', { x: rwy(k.end), why: c.reason(u, k.end, true) }); } } }
        // somebody about to cross in front of you
        if (gs > 1 && !(k && k.hold - a.s < 260)) { const m = c.conflict(P, a.s, gs); if (m && f.gave?.id !== m.a.id && once('give', 25000)) { f.gave = { id: m.a.id, t: now }; return say(GT, 'giveWay', { w: c.who(m.a), side: c.side(x.p, x.hdg, m.a.m) }); } }
        if (f.gave && !f.gave.done && now - f.gave.t > 8000) { const o = c.sim.ac.find((q) => q.id === f.gave.id), m = o && c.conflict(P, a.s, 5); if (!m || m.a.id !== f.gave.id) { f.gave.done = true; if (gs < 1) return say(GT, 'carryOn'); } }
        if (f.phase === 'taxi') {
          if (x.xpdr === 0 && a.left < 900 && f.sq && once('xpdr', 90000)) return say('ground', 'xpdr', { sq: dig(f.sq) });
          if (a.left < 380 && !(k && !k.done)) { f.phase = 'handoff'; this.expect('freq', [['frequency', PLACE.freq.tower, `\\b${PLACE.freq.tower.replace('.', '\\.?')}|\\btower\\b`, false]]); return say('ground', 'toTower'); }
        }
      }
      if (f.phase === 'holdShort' && once('look', 2500)) {
        const d = this.decide(), [, off] = this.R().S(x.p);
        if (d.act !== 'hold' && Math.abs(off) < HOLD(this.R()) + 70) { f.pending = null; return { stn: 'tower', ...(d.act === 'luw' ? this.giveLuw(d) : this.giveTko(d)) }; }
      }
      if (f.phase === 'luw' && on && on.r === this.R() && once('look', 1500)) {
        const E = runwayEnd(f.rwy), al = Math.abs(angDiff(x.hdg, E.hdg)); if (al < 15 && now - f.luwT > 9000) { const d = this.decide(true); if (d.act === 'tko' || d.act === 'now') { f.pending = null; return { stn: 'tower', ...this.giveTko(d) }; } }
      }
      if (f.phase === 'takeoff') { if (!x.thrustTO && gs < 5 && on && now - f.tkoT > 45000 && once('roll', 60000)) return say('tower', 'roll'); }
      // you have landed
      if (['land', 'final', 'vector'].includes(f.phase) && f.air) { if (gs < 34) { const bad = f.phase !== 'land'; f.phase = 'landed'; f.air = false; f.rt = null; this.expect('freq', [['frequency', PLACE.freq.ground, `\\b${PLACE.freq.ground.replace('.', '\\.?')}|\\bground\\b`, false]]); return say('tower', bad ? 'badLanding' : f.plan?.exit?.name ? 'offRwy' : 'vacate'); } }
      if (['landed', 'rejected'].includes(f.phase) && f.res && !this.onRwy(25)) f.res = null;
      return null;
    }
    // ------------------------------------------------ in the air
    f.air = true; const ft = x.ft;
    if (before || f.phase === 'takeoff') {
      if (x.alt > 60) f.res = null;
      if (x.xpdr === 0 && x.alt > 120 && f.sq && once('xpdr', 60000)) return say('tower', 'xpdr', { sq: dig(f.sq) });
      if (x.alt > 300) { f.phase = 'departed'; f.pending = null; return say('tower', 'toDep'); }
      return null;
    }
    if (f.stn === 'approach' && x.xpdr > 0 && f.sq && x.sq !== f.sq && f.radar && !f.arrv && once('sqw', 120000)) return say('approach', 'xpdrWrong', { now: dig(x.sq), sq: dig(f.sq) });
    // on the way out: higher in steps, then down again in good time for the airport you have planned
    if (f.phase === 'departed' && f.radar && f.stn === 'approach' && f.up && !f.req && !f.arrv && x.to && x.to.icao !== APT) {
      const cap = x.to.d < 280000 ? 17000 : x.to.d < 600000 ? 24000 : 35000;
      if (!f.tod && ft > 12500 && x.to.d / 1852 < (ft - 10000) / 300 + 38) { f.tod = true; f.up = 11000; this.expect('alt', [['altitude', '11000', '\\b11000\\b|level 110\\b', 'num']]); return say('approach', 'pilotD', { lv: lvl(11000), city: S(x.to.city), mi: nm(x.to.d) }); }
      if (!f.tod && ft > f.up - 1500 && f.up < cap && x.vs > 300 && once('clb', 20000)) { f.up = [10000, 12000, 17000, 24000, 35000].find((q) => q > Math.max(f.up, ft + 500) && q <= cap) || Math.max(cap, Math.ceil(ft / 1000) * 1000); const own = f.ownNav ? '' : ', resume own navigation'; f.ownNav = true; this.expect('alt', [['altitude', String(f.up), `\\b${f.up}\\b|level ${f.up / 100}\\b`, 'num']]); return say('approach', 'lvl', { verb: 'climb', lv: lvl(f.up) + own }); }
    }
    const { D, y } = this.final(f.arr || f.rwy), lined = Math.abs(y) < 900 && Math.abs(angDiff(x.hdg, runwayEnd(f.arr || f.rwy).hdg)) < 25;
    if (f.phase === 'vector' && f.stn === 'approach' && !(f.dev > now) && once('vec', 3000)) {
      const v = this.vector(), ils = () => { f.ils = true; const what = v.leg === 'final' ? 'continue' : this.turnSay(v.hdg), s = this.spdSay(v); this.give(v); return say('approach', 'ilsOk', { mi: nm(v.D), what: what + s, alt: lvl(v.alt) }); };
      if (v.leg === 'final') { const had = f.ils; const r = had ? null : ils(); f.phase = 'inbound'; return r; }
      if (v.leg === 'join' && !f.ils && v.run < 46000) return ils();
      const turn = Math.abs(angDiff(v.hdg, f.vh)) > 15, down = v.alt < f.va, age = now - (f.vt || 0);
      if ((turn && age > 9000) || (down && age > 15000)) { const what = [turn || v.leg !== f.leg ? this.turnSay(v.hdg) : '', down || turn ? this.altSay(v.alt) : ''].filter(Boolean).join(', ') + this.spdSay(v); this.give(v); return say('approach', 'vec', { what }); }
      // flying something else than you were told
      const off = Math.abs(angDiff(x.hdg, f.vh)); if (age > 30000 && off > 20 && f.vd != null && off > f.vd - 4 && once('offh', 40000)) { f.vt = now; return say('approach', 'offHdg', { h: dig(String(Math.round(x.hdg) || 360).padStart(3, '0')), what: this.turnSay(f.vh) }); } if (once('offc', 8000)) f.vd = off;
      if (age > 40000 && ((ft > f.va + 700 && x.vs > -250) || (ft < f.va - 500 && !(x.vs > 200) && !lined)) && once('offa', 50000)) return say('approach', 'offAlt', { at: lvl(Math.round(ft / 100) * 100), verb: ft > f.va ? 'descend' : 'climb', alt: lvl(f.va) });
      f.wide = v.wide;
    }
    if ((f.phase === 'inbound' || (f.phase === 'vector' && f.ils)) && f.stn === 'approach') {
      if (D < 16500 && D > 0 && (lined || (f.visual && Math.hypot(...x.p) < 13000))) { f.phase = 'final'; this.expect('freq', [['frequency', PLACE.freq.tower, `\\b${PLACE.freq.tower.replace('.', '\\.?')}|\\btower\\b`, false]]); return say('approach', 'toTwrAir', { mi: nm(D) }); }
      if (f.phase === 'inbound' && !f.visual && D < 14000 && Math.abs(y) > 1500 && once('offl', 60000)) { Object.assign(f, { phase: 'vector', ils: false, leg: null, side: null, va: null }); const v = this.vector(); this.give(v); return say('approach', 'offLoc', { what: `${this.turnSay(v.hdg)}, ${this.altSay(v.alt)}` }); }
    }
    if (f.phase === 'final' && f.stn === 'approach' && D > 0 && D < 8500 && once('twr2', 30000)) return say('approach', 'toTwrAir', { mi: nm(D) });
    if (['inbound', 'final', 'land'].includes(f.phase) && D > 3500 && D < 15000 && x.vs < -300 && x.alt < D * 0.0524 * 0.5 && once('low', 25000)) return say(f.stn === 'tower' ? 'tower' : 'approach', 'lowAlt');
    const again = () => Object.assign(f, { phase: 'departed', res: null, leg: null, ils: false, va: null, up: LOW + 1000, radar: false, req: { kind: 'approach', rwy: f.rwy } });
    if (f.phase === 'final' && f.stn === 'tower' && once('look', 2500)) { const L = this.landing(); if (D < 12500 && D > 0 && L.ok) return { stn: 'tower', ...this.clearLand() }; if (D < 900 && D > 0 && !L.ok) { again(); return say('tower', 'goAroundCmd', { why: L.why, alt: lvl(Math.max(LOW + 1000, Math.ceil(x.ft / 1000) * 1000)) }); } }
    if (f.phase === 'land') { const u = c.user(this.R(), 0); if (u && D < 1500 && D > 150) { again(); return say('tower', 'goAroundCmd', { why: c.reason(u, f.rwy), alt: lvl(Math.max(LOW + 1000, Math.ceil(x.ft / 1000) * 1000)) }); } }
    return null;
  }
  // coming in: your gate, the exit that suits you and the way between them, known before you land (the airport map shows it: f.plan)
  // and kept up to date while you slow down. -> what Tower should say about the exit now, if anything
  arrPlan(x, gs, now) {
    const f = this.f, land = ['inbound', 'final', 'land', 'landed'].includes(f.phase) || (f.phase === 'vector' && f.arr), end = f.arr || f.rwy;
    if (!land || !end) { if (f.plan) f.plan = f.gate = null; return null; }
    if (!x.onGround) {
      const E = runwayEnd(end); f.exitT = 0; f.exitOn = null;
      if (f.plan && f.plan.key === end + OWN_STAND) { this.ctl.exitPlan(end, E.r.P(E.sThr, 0), 95, OWN_STAND, true); return null; }   // (the ways from the other exits, one at a time: ready before you land)
      if (now - (f.planT || 0) < 3000) return null; f.planT = now; f.plan = this.ctl.exitPlan(end, E.r.P(E.sThr + E.dir * 420, 0), 68); f.gate = this.gen.stand(OWN_STAND); if (f.plan) { f.plan.key = end + OWN_STAND; f.plan.end = null; f.plan.rwy = end; } return null;
    }
    const on = this.onRwy(); if (!on || gs < 3 || gs > 125 || now - (f.planT || 0) < 1000) return null; f.planT = now;
    const E = runwayEnd(end); if (on.r !== E.r || Math.abs(angDiff(x.hdg, E.hdg)) > 25) return null;   // turning off already
    const old = f.exitOn, left = old ? (old.s - on.r.S(x.p)[0]) * E.dir : 0, v = gs * 0.514; if (old && left > Math.max(0, (v * v - 400) / 4.4)) return null;   // still good
    const p = this.ctl.exitPlan(end, x.p, v); if (!p?.exit?.name || (old && p.exit.name === old.name)) return null;
    p.key = end + OWN_STAND; p.rwy = end; f.plan = p; f.exitOn = p.exit; if (old && now - f.exitT < 5000) return null; f.exitT = now; return old ? 'exitNext' : 'exitAt';
  }
  approvePush() {
    const f = this.f; f.face = pushFace(OWN_STAND, f.rwy); f.pushOk = true; f.startup = true; f.phase = 'push'; this.expect('push', [['direction', f.face, `\\b${f.face}\\b|\\b${OPP[f.face]}\\b|\\bpush`, false]]);
    return { say: this.line('push', this.vars('ground', { face: f.face, tail: OPP[f.face] })) };
  }
  // why you are (not) waiting, right now
  reasonNow() {
    const f = this.f, c = this.ctl;
    if (f.wantPush) { const b = c.pushBlock(); return b ? { why: `the ${c.who(b)} is ${c.doing(b)} behind you`, n: 1, sec: 60 } : null; }
    if (f.phase === 'holdShort') { const d = this.decide(); return d.act === 'hold' ? { why: d.why, n: d.n || 1, sec: d.sec || (d.a?.state === 'final' ? d.a.d / 72 + 45 : 60) + ((d.n || 1) - 1) * 100 } : null; }
    if (f.phase === 'luw') { const d = this.decide(true); return ['hold', 'luw'].includes(d.act) ? { why: d.why, n: 1, sec: d.sec || 40 } : null; }
    if (f.gave && !f.gave.done) { const o = c.sim.ac.find((q) => q.id === f.gave.id); if (o) return { why: `the ${c.who(o)} is passing ahead of you`, n: 1, sec: 30 }; }
    const k = f.rt?.cross.find((q) => !q.ok); if (k) { const u = c.user(runway(k.end), 5200); if (u) return { why: `${c.reason(u, k.end, true)}, on runway ${rwy(k.end)}`, n: 1, sec: 60 }; }
    if (f.phase === 'final') { const L = this.landing(); if (!L.ok) return { why: L.why, n: L.n, sec: 60 }; }
    return null;
  }
}
const RW = (e) => `\\b0?${parseInt(e)} ?(left|right|center|centre|l|r|c)?\\b`;
export const lvl = (ft) => (!US && ft >= 10000) || ft >= 18000 ? `flight level ${dig(String(Math.round(ft / 100)).padStart(3, '0'))}` : (ft >= 10000 ? dig(String(Math.floor(ft / 1000))) : { 1: 'one', 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven', 8: 'eight', 9: 'nine' }[Math.floor(ft / 1000)] || '') + (ft >= 1000 ? ' thousand' : '') + (ft % 1000 ? `${ft >= 1000 ? ' ' : ''}${['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'][Math.round((ft % 1000) / 100) % 10]} hundred` : '') + (US ? '' : ' feet');
export const nm = (m) => (m < 1.5 * 1852 ? miles(m) : `${dig(Math.round(m / 1852))} miles`);   // "one two miles"
export const firstAlt = () => ((PLACE.elev || 0) < 1500 ? (US ? 5000 : 6000) : Math.ceil(((PLACE.elev || 0) + 4500) / 1000) * 1000);   // the first height after take-off
export const metres = (d) => (US ? `${dig(Math.max(100, Math.round(d * 3.28 / 100) * 100) >= 1000 ? Math.round(d * 3.28 / 1000) : Math.max(1, Math.round(d * 3.28 / 100)))} ${d * 3.28 >= 950 ? 'thousand' : 'hundred'} feet` : d >= 950 ? 'one kilometre' + (d >= 1500 ? ' or more' : '') : `${dig(Math.max(1, Math.round(d / 100)))} hundred metres`);
export const mins = (s) => (s < 50 ? 'less than a minute' : s < 90 ? 'one minute' : `${dig(Math.round(s / 60))} minutes`);

// what the controller does with each kind of call (this = AtcBrain)
export const H = {
  unknown(t, stn) { return { say: this.line('unreadable', this.vars(stn)) }; },   // never heard any more: atcSense.js answers with the next instruction instead
  contact(t, stn) {
    if (stn === 'approach') return H.radar.call(this, t, stn);
    if (stn === 'tower' && this.c.onGround && ['handoff', 'taxi', 'tower'].includes(this.f.phase)) return H.readyDep.call(this, t, stn);
    if (stn === 'tower' && !this.c.onGround) return H.land.call(this, t, stn);
    if (stn === 'ground' && this.f.phase === 'landed') return H.arrival.call(this, t, stn);
    return { say: this.line('contact', this.vars(stn)) };
  },
  ack() { return null; },
  radio(t, stn) { return { say: this.line('radio', this.vars(stn)) }; },
  time(t, stn) { return { say: this.line('time', this.vars(stn)) }; },
  info(t, stn) { const e = this.ctl.env(); return { say: this.line('info', this.vars(stn, { use: this.c.onGround ? 'departure' : 'landing', rwy: rwy(this.c.onGround ? this.f.rwy : this.f.arr || ARR[0]), vis: US ? (e.vis >= 16 ? dig(10) : e.vis < 1.6 ? 'less than one' : dig(Math.round(e.vis / 1.6))) : e.vis < 1 ? 'less than one' : dig(Math.min(10, Math.round(e.vis))) })) }; },
  windCheck(t, stn) { return { say: this.line('windOnly', this.vars(stn)) }; },
  qnh(t, stn) { return /\b(weather|atis|information|wind)\b/.test(t) ? H.info.call(this, t, stn) : { say: this.line('qnh', this.vars(stn)) }; },
  braking(t, stn) { const w = this.ctl.env(), wet = w.mmh > 7 ? 'wet with standing water' : w.wet > 0.35 ? 'wet' : w.wet > 0.08 ? 'damp' : 'dry'; return { say: this.line('braking', this.vars(stn, { sfc: wet, br: w.mmh > 7 ? 'medium' : 'good' })) }; },
  medical(t, stn) { const f = this.f; f.askPrio = !this.c.onGround && !f.prio; return { say: this.line('dist', this.vars(stn, { what: `roger, medical assistance will be standing by at the gate${f.askPrio ? ', do you require priority handling?' : ''}` })) }; },
  fuel(t, stn) { this.f.prio = true; return { say: this.line('dist', this.vars(stn, { what: 'roger, low fuel, you have priority, say fuel remaining in minutes and persons on board' })) }; },
  priority(t, stn) { const f = this.f, yes = !/\b(no|negative|not)\b/.test(t); f.askPrio = false; f.prio = yes; return { say: this.line('dist', this.vars(stn, { what: yes ? 'roger, priority handling, expect no delay' : 'roger, advise if that changes' })) }; },
  // "what are we supposed to do now?", or simply telling him you are at the runway
  next(t, stn) { const c = this.c, a = c.onGround && this.along(); return c.onGround && (this.onRwy() || (a && a.left < 120)) ? H.readyDep.call(this, t, stn) : H.status.call(this, t, stn); },
  arrivals(t, stn) { const L = this.ctl.finals(null).slice(0, 2); return { say: this.line('dist', this.vars(stn, { what: L.length ? L.map((o) => `${this.ctl.who(o)} on ${miles(o.d)} final runway ${rwy(o.E.end)}`).join(', then ') : 'no arrivals on final right now' })) }; },
  // anybody on the taxiways of your route, ahead of you?
  onWay(t, stn) {
    const P = this.path(), a = this.along(), L = P && a ? this.ctl.sim.ac.filter((o) => o.alt < 3 && !['parked', 'final', 'takeoff'].includes(o.state)).map((o) => { const s = P.nearest(o.m); return { o, d: s - a.s, off: dist(P.at(s), o.m) }; }).filter((q) => q.off < 30 && q.d > 20).sort((x, y) => x.d - y.d) : null;
    if (!L) return H.traffic.call(this, t, stn); const q = L[0];
    return { say: this.line('dist', this.vars(stn, { what: q ? `affirm, ${this.ctl.who(q.o)} ahead of you on your route, ${metres(q.d)}, ${this.ctl.doing(q.o)}${L.length > 1 ? `, and ${dig(L.length - 1)} more in front of it` : ''}` : 'negative, your route is clear all the way to the runway' })) };
  },
  status(t, stn) { return { say: this.line('isNow', this.vars(stn, { now: this.nowFull() })) }; },
  distance(t, stn) {
    const f = this.f, c = this.c; if (c.onGround) { const a = this.along(); return a ? { say: this.line('dist', this.vars(stn, { what: `${metres(Math.max(0, a.left))} of taxi to go` })) } : H.where.call(this, t, stn); }
    if (c.to && c.to.icao !== APT && !this.arriving()) return { say: this.line('dist', this.vars(stn, { what: `${nm(c.to.d)} to ${S(c.to.city)}` })) };
    if (['vector', 'inbound', 'final', 'land'].includes(f.phase)) { const { D } = this.final(f.arr || f.rwy), run = f.phase === 'vector' ? this.vector().run : D; return { say: this.line('dist', this.vars(stn, { what: `${nm(Math.max(0, run))} to touchdown runway ${rwy(f.arr || f.rwy)}` })) }; }
    return { say: this.line('dist', this.vars(stn, { what: `${nm(Math.hypot(...c.p))} ${compass(hdgOf(...c.p))} of the field` })) };
  },
  bye(t, stn) { return ['handoff', 'departed', 'final', 'landed'].includes(this.f.phase) ? { say: this.line('bye', this.vars(stn)) } : null; },
  smalltalk(t, stn) { const n = this.ctl.sim.ac.filter((a) => a.state !== 'parked').length; return { say: this.line('small', this.vars(stn, { busy: n > 6 ? 'busy one today' : n > 3 ? 'steady traffic' : 'quiet at the moment' })) }; },
  unable(t, stn) { this.f.pending = null; return { say: this.line('unableAck', this.vars(stn)) }; },
  sayAgain(t, stn) {   // the last message again, worded differently
    const L = this.f.last; if (!L || !BANK[L.key]) return { say: this.line('unreadable', this.vars(stn)) };
    return { say: BANK[L.key][this.f.used[L.key] ?? 0]({ ...L.v, cs: `${this.f.cs.say}, I say again` }) };   // the same words, as it should be
  },
  mayday(t, stn) { return { say: this.line('mayday', this.vars(stn)) }; },
  freq(t, stn) {
    const D = ['Departure', DEPARTURE], G = ['Ground', GROUND], W = ['Tower', TOWER], f = this.f;
    const which = /\b(departure|approach)\b/.test(t) ? D : /\bground\b/.test(t) ? G : /\btower\b/.test(t) ? W : ['takeoff', 'departed'].includes(f.phase) ? D : f.phase === 'landed' ? G : stn === 'ground' ? W : G;
    return { say: this.line('freq', this.vars(stn, { which: which[0], f: freq(which[1]) })) };
  },

  // ---------------------------------------------------------------- questions
  why(t, stn) { const r = this.reasonNow(); return { say: r ? this.line('whyNot', this.vars(stn, { why: r.why })) : this.line('noWait', this.vars(stn, { now: this.nowSay() })) }; },
  howLong(t, stn) {
    if (!this.c.onGround && ['vector', 'inbound', 'final', 'land'].includes(this.f.phase)) { const f = this.f, q = this.seq(), run = f.phase === 'vector' ? this.vector().run : this.final().D; return { say: this.line('seq', this.vars(stn, { n: dig(q.n), rwy: rwy(f.arr || f.rwy), behind: q.a ? ` behind the ${this.ctl.who(q.a)}` : '', mi: nm(Math.max(0, run)), min: mins(run / Math.max(60, this.c.v * 0.5144)) })) }; }
    const r = this.reasonNow(), f = this.f, a = f.phase === 'taxi' && this.along(); if (r) return { say: this.line('delay', this.vars(stn, { min: mins(r.sec), n: dig(r.n), why: r.why })) };
    if (a) { const A = this.ctl.aheadFor(this.R(), a.left); if (A.length) return { say: this.line('delay', this.vars(stn, { min: mins(a.left / 7 + A.length * 90), n: dig(A.length + 1), why: `behind the ${this.ctl.who(A[A.length - 1])}` })) }; }
    return { say: this.line('noWait', this.vars(stn, { now: this.nowSay() })) };
  },
  traffic(t, stn) {
    const c = this.c, L = this.ctl.around(c.p, c.hdg, c.onGround ? 1500 : 12000), want = /\bleft\b/.test(t) ? 'on your left' : /\bright\b/.test(t) ? 'on your right' : /\bbehind\b/.test(t) ? 'behind you' : /\b(ahead|front)\b/.test(t) ? 'ahead' : null;
    const x = want ? L.find((q) => q.side === want) : L[0]; if (!x) { const fin = this.ctl.finals(null)[0]; return fin && !want ? { say: this.line('whyNot', this.vars(stn, { why: `nothing close to you, next is a ${this.ctl.who(fin)} on ${miles(fin.d)} final for runway ${rwy(fin.E.end)}` })) } : { say: this.line('noTraffic', this.vars(stn, { side: want })) }; }
    return { say: this.line('seen', this.vars(stn, { w: this.ctl.who(x.a), what: this.ctl.doing(x.a), dist: x.d > 1800 ? miles(x.d) : metres(x.d), side: x.side })) };
  },
  where(t, stn) { const c = this.c; if (!c.onGround) return { say: this.line('dist', this.vars(stn, { what: `radar shows you ${nm(Math.hypot(...c.p))} ${compass(hdgOf(...c.p))} of the field, heading ${dig(String(Math.round(c.hdg) || 360).padStart(3, '0'))}, ${lvl(Math.round(c.ft / 100) * 100)}` })) }; return { say: this.line('where', this.vars(stn, { on: c.gate ? this.gen.stand(OWN_STAND) : this.ctl.whereAmI(c.p), face: compass(c.hdg) })) }; },
  nextTurn(t, stn) {
    const f = this.f, a = this.along(); if (!a) return H.taxi.call(this, t, stn); if (/\b(confirm|say|route)\b/.test(t)) return { say: this.line(f.rt.stand ? 'arrival' : 'taxiAgain', this.vars(stn, { route: f.route, stand: f.stand })) };
    const i = f.rt.steps.findIndex((s) => s.s > a.s + 15); if (i < 0) return { say: this.line('lastTurn', this.vars(stn, { where: f.rt.stand ? f.stand : `runway ${rwy(f.rwy)}` })) };
    const s = f.rt.steps[i], n = f.rt.steps[i + 1]; return { say: this.line('turn', this.vars(stn, { dist: metres(s.s - a.s), turn: s.dir === 'straight ahead' ? s.dir : `turn ${s.dir}`, tw: twy(s.name), then: n ? `, then ${n.dir === 'straight ahead' ? n.dir : n.dir} on ${twy(n.name)}` : '' })) };
  },

  // ---------------------------------------------------------------- on the ground, before departure
  clearance(t, stn) {
    const f = this.f;
    if (stn !== 'ground') return { say: this.line('wrongToGround', this.vars(stn)) };
    const city = cityIn(t); if (city && !f.clr) f.dest = city;   // once cleared, the clearance stands as given
    if (f.clr) return { say: this.line('clearanceAgain', this.vars(stn, this.clrVars())) };
    const q = this.asked(t); if (q?.end) f.rwy = q.end;
    if (!f.dest) { f.askedDest = true; return { say: this.line('askDest', this.vars(stn)) }; }
    return this.giveClearance(stn);
  },
  startup(t, stn) {
    const f = this.f; if (stn !== 'ground') return { say: this.line('wrongToGround', this.vars(stn)) };
    if (!f.clr) return { say: this.line('needClr', this.vars(stn)) };
    if (f.startup) return { say: this.line('startupAgain', this.vars(stn)) };
    f.startup = true; if (f.phase === 'cleared') f.phase = 'startup'; return { say: this.line('startup', this.vars(stn)) };
  },
  push(t, stn) {
    const f = this.f; if (stn !== 'ground') return { say: this.line('wrongToGround', this.vars(stn)) };
    if (!f.clr) return { say: this.line('needClr', this.vars(stn)) };
    if (!this.c.gate) return { say: this.line('offGate', this.vars(stn)) };
    if (f.pushOk) return { say: this.line('pushAgain', this.vars(stn, { face: f.face, tail: OPP[f.face] })) };
    const b = this.ctl.pushBlock(); if (b) { f.wantPush = true; return { say: this.line('pushHold', this.vars(stn, { w: this.ctl.who(b), what: this.ctl.doing(b) })) }; }
    return this.approvePush();
  },
  taxi(t, stn) {
    const f = this.f; if (!this.c.onGround) return H.contact.call(this, t, stn);
    if (stn !== 'ground') return { say: this.line('wrongToGround', this.vars(stn)) };
    if (['landed', 'taxiIn'].includes(f.phase) || /\b(gate|stand|bay|parking|ramp)\b/.test(t)) return H.arrival.call(this, t, stn);
    if (!f.clr) return { say: this.line('needClr', this.vars(stn)) };
    if (this.c.gate) return { say: this.line('dist', this.vars(stn, { what: f.pushOk ? `you are still at the gate, push back is approved, facing ${f.face}, call for taxi when you are off it` : 'you are still at the gate, call for push back first' })) };
    if (this.c.engines < 2) return { say: this.line('engNotRunning', this.vars(stn)) };
    const q = this.asked(t); if (q?.bad) return { say: this.line('rwyBad', this.vars(stn, { want: rwy(q.bad), why: q.why })) };
    if (q?.end && q.end !== f.rwy) return this.giveTaxi(q.end);
    if (f.taxiOk && f.rt && this.along().off < 65) return { say: this.line('taxiAgain', this.vars(stn, { route: f.route })) };
    return this.giveTaxi(f.rwy);
  },
  rwyChange(t, stn) {
    const f = this.f; if (!this.c.onGround) return stn === 'approach' ? H.vectors.call(this, t, stn) : H.land.call(this, t, stn);
    const q = this.asked(t); if (!q) return H.unknown.call(this, t, stn);
    if (q.bad) return { say: this.line('rwyBad', this.vars(stn, { want: rwy(q.bad), why: q.why })) };
    if (q.end === f.rwy) return { say: this.line('rwySame', this.vars(stn)) };
    if (f.taxiOk && f.rt && ['taxi', 'handoff', 'tower', 'holdShort'].includes(f.phase)) { f.res = null; return this.giveTaxi(q.end); }   // already moving: the new way there
    f.rwy = q.end; return { say: this.line('rwyGood', this.vars(stn, { note: q.note ? ', ' + q.note : '' })) };
  },
  cross(t, stn) {
    const f = this.f, a = this.along(), k = f.rt?.cross.find((q) => !q.done); if (!k) return { say: this.line('crossNone', this.vars(stn, { route: f.route || 'your route' })) };
    if (k.ok) return { say: this.line('crossOk', this.vars(stn, { x: rwy(k.end) })) };
    const u = this.crossUser(k); if (u || a.s < k.hold - 400) { k.told = true; return { say: this.line('crossHold', this.vars(stn, { x: rwy(k.end), why: u ? this.ctl.reason(u, k.end, true) : 'I will call you when you get there' })) }; }
    const x = this.crossOpen(k); f.res = runway(k.end).id; return { say: this.line('crossOk', this.vars(stn, { x })) };
  },
  readyDep(t, stn) {
    const f = this.f; if (!this.c.onGround) return H.land.call(this, t, stn);
    if (stn !== 'tower') return { say: this.line('wrongToTower', this.vars(stn)) };
    // standing on a runway already: that one is yours, whatever was planned
    const at = this.onRwy(); if (at && at.r !== this.R()) { const E = [at.r.le, at.r.he].map((e) => runwayEnd(e)).sort((a, b) => Math.abs(angDiff(this.c.hdg, a.hdg)) - Math.abs(angDiff(this.c.hdg, b.hdg)))[0]; f.rwy = E.end; if (f.phase === 'takeoff') f.phase = 'tower'; }
    if (f.phase === 'takeoff') return { say: this.line('tkoAgain', this.vars(stn)) };
    if (this.onRwy() && this.onRwy().r === this.R()) return H.linedUp.call(this, t, stn);
    const q = this.asked(t); if (q?.end && q.end !== f.rwy) { const [, d] = runway(q.end).S(this.c.p); if (Math.abs(d) < HOLD(runway(q.end)) + 90) f.rwy = q.end; }
    if (!f.clr) return { say: this.line('needClr', this.vars(stn)) };
    const [s, d] = this.R().S(this.c.p), a = this.along(), there = a ? a.left < 90 && a.off < 90 : Math.abs(d) < HOLD(this.R()) + 60 && s > -100 && s < this.R().len + 100;
    if (!there) { f.phase = 'tower'; const A = a ? this.ctl.aheadFor(this.R(), a.left) : []; return { say: this.line('notThere', this.vars(stn, { num: A.length ? `, you are number ${dig(A.length + 1)} behind the ${this.ctl.who(A[A.length - 1])}` : '' })) }; }
    if (this.c.xpdr === 0 && f.sq && !(f.xpdrTold > Date.now() - 60000)) { f.xpdrTold = Date.now(); f.phase = 'tower'; return { say: this.line('xpdr', this.vars(stn, { sq: dig(f.sq) })) }; }
    f.readyT ??= this.ctl.sim.t; return this.depart();
  },
  linedUp(t, stn) {
    const f = this.f; if (stn !== 'tower') return { say: this.line('wrongToTower', this.vars(stn)) };
    const on = this.onRwy(); if (!on || on.r !== this.R()) return H.readyDep.call(this, t, stn);
    if (f.phase === 'takeoff') return { say: this.line('tkoAgain', this.vars(stn)) };
    const d = this.decide(true); if (d.act === 'tko' || d.act === 'now') return this.giveTko(d);
    f.phase = 'luw'; f.res = this.R().id; f.luwT = Date.now(); return { say: this.line('waitLined', this.vars(stn, { why: d.why })) };
  },
  reject(t, stn) { const f = this.f; f.phase = 'rejected'; f.timers = []; f.pending = null; f.rt = null; f.taxiOk = false; f.readyT = null; return { say: this.line('reject', this.vars(stn)) }; },
  arrival(t, stn) {
    if (stn !== 'ground') return { say: this.line('wrongToGround', this.vars(stn)) };
    if (this.f.phase === 'taxiIn' && this.along()?.off < 65) return { say: this.line('arrival', this.vars(stn, { stand: this.f.stand, route: this.f.route })) };
    return this.taxiIn();
  },
  returnStand(t, stn) { if (stn !== 'ground') return { say: this.line('wrongToGround', this.vars(stn)) }; this.f.timers = []; return this.taxiIn('returnStand'); },

  // ---------------------------------------------------------------- in the air
  radar(t, stn) {
    const f = this.f, c = this.c; if (c.onGround) return { say: this.line('onGround', this.vars(stn)) }; if (f.phase === 'takeoff') f.phase = 'departed';
    if (c.xpdr === 0) return { say: this.line('xpdr', this.vars(stn, { sq: dig(f.sq || (f.sq = '4' + int(0, 7) + int(0, 7) + int(1, 7))) })) };
    if (f.phase === 'vector') { f.radar = true; return { say: this.line('onVec', this.vars(stn, { h: dig(String(f.vh).padStart(3, '0')), alt: lvl(f.va), rwy: rwy(f.arr) })) }; }
    if (['inbound', 'final', 'land'].includes(f.phase)) return { say: this.line('isNow', this.vars(stn, { now: this.nowFull() })) };
    // coming in, or an approach already asked for: straight on with it, nothing to ask you twice
    if (f.arrv || f.phase === 'new' || (f.req && !f.req.icao) || (f.up && c.to?.icao === APT)) return this.startVectors(f.req?.rwy || ARR[0]);
    f.radar = true; const at = lvl(Math.round(c.ft / 100) * 100); if (f.phase === 'departed' && !f.up && c.ft > (firstAlt() >= 9000 ? 11500 : 9500)) return { say: `${f.cs?.say || ''}, ${PLACE.departure}, radar contact at ${at}, continue on course${c.to && c.to.icao !== APT ? `, ${S(c.to.city)} is ${nm(c.to.d)} ahead` : ''}.` };
    if (f.phase === 'departed' && !f.up) { f.up = firstAlt() >= 9000 ? 12000 : 10000; return { say: this.line('radar', this.vars(stn, { alt: lvl(f.up), at })) }; }
    if (f.phase === 'departed' && f.up && f.up > c.ft + 300 && c.to && c.to.icao !== APT) return { say: this.line('radar', this.vars(stn, { alt: lvl(f.up), at })) };
    return { say: this.line('radarIn', this.vars(stn, { mi: nm(Math.hypot(...c.p)), dir: compass(hdgOf(...c.p)), at })) };
  },
  level(t, stn) {
    const f = this.f, fl = t.match(/flight level (\d{2,3})/), n = fl ? +fl[1] * 100 : (+(t.match(/\b(\d{3,5})\b/)?.[1] || 0) * (/\bclimb (to )?[1-4]\d0\b/.test(t) ? 100 : 1)), up = n ? n > this.c.ft : !/\b(descend|descent|lower)\b/.test(t), to = n || (up ? Math.ceil((this.c.ft + 4000) / 1000) * 1000 : Math.max(LOW, Math.floor((this.c.ft - 3000) / 1000) * 1000));
    if (this.c.onGround || stn === 'ground') return H.unknown.call(this, t, stn); if (to > 39800) return { say: this.line('unableAck', this.vars(stn)) }; if (to < LOW) return { say: this.line('minAlt', this.vars(stn, { alt: lvl(LOW) })) };
    f.up = to; if (f.phase === 'vector') { f.va = to; f.vt = Date.now(); } this.expect('alt', [['altitude', String(to), `\\b${to}\\b|level ${to / 100}\\b`, 'num']]); return { say: this.line('lvl', this.vars(stn, { verb: up ? 'climb' : 'descend', lv: lvl(to) })) };
  },
  heading(t, stn) {
    if (this.c.onGround || stn === 'ground') return H.unknown.call(this, t, stn); const f = this.f, h = t.match(/heading (\d{1,3})/), dr = t.match(/direct (?:to )?([a-z]+)/), lr = t.match(/turn (left|right)/), v = f.phase === 'vector'; if (v) f.dev = Date.now() + 60000;   // your own heading for a minute, then vectors again
    return { say: this.line('hdgOk', this.vars(stn, { what: (h ? `heading ${dig(h[1].padStart(3, '0'))}` : dr ? `direct ${S(dr[1][0].toUpperCase() + dr[1].slice(1))}` : lr ? `${lr[1]} turn` : 'deviation, report back on course') + (v ? ', expect vectors back to the localizer' : '') })) };
  },
  vectors(t, stn) {
    const f = this.f, c = this.c; if (c.onGround) return H.unknown.call(this, t, stn); if (stn === 'ground') return { say: this.line('wrongToTower', this.vars(stn)) };
    const q = this.asked(t, true); if (q?.bad) { return { say: this.line('rwyBad', this.vars(stn, { want: rwy(q.bad), why: q.why, rwy: rwy(ARR[0]) })) }; }
    // an approach at the airport you are flying to, still beyond this controller's radar: passed on, and remembered
    const here = new RegExp(`\\b(${NM}|${PLACE.city.toLowerCase()})\\b`).test(t); if (c.to && c.to.icao !== APT && !here && !f.arrv) { const city = S(c.to.city); if (!hasAirport(c.to.icao)) return { say: this.line('noAppr', this.vars(stn, { city })) }; f.req = { kind: 'approach', rwy: null, icao: c.to.icao }; return { say: this.line('passOn', this.vars(stn, { city, mi: nm(Math.max(3704, c.to.d - 65000)) })) }; }
    if (stn === 'tower') { const { D, y } = this.final(q?.end || f.arr || ARR[0]); if (['final', 'land', 'inbound'].includes(f.phase) || (D > 0 && D < 15000 && Math.abs(y) < 1500)) return H.land.call(this, t, stn); f.req = { kind: 'approach', rwy: q?.end || f.req?.rwy || ARR[0] }; return { say: this.line('toApp', this.vars(stn)) }; }
    const end = q?.end || f.req?.rwy || ARR[0]; if (['vector', 'inbound'].includes(f.phase) && end === f.arr) return { say: this.line('isNow', this.vars(stn, { now: this.nowFull() })) };
    return this.startVectors(end);
  },
  land(t, stn) {
    const f = this.f; if (this.c.onGround) return ['landed', 'land'].includes(f.phase) ? null : H.unknown.call(this, t, stn);
    if (stn === 'approach') return H.vectors.call(this, t, stn); if (stn === 'ground') return { say: this.line('wrongToTower', this.vars(stn)) };
    const q = this.asked(t, true); if (q?.bad) return { say: this.line('rwyBad', this.vars(stn, { want: rwy(q.bad), why: q.why, rwy: rwy(ARR[0]) })) };
    if (f.phase === 'land' && (!q || q.end === f.rwy)) return { say: this.line('landOk', this.vars(stn)) };
    if (q?.end) f.rwy = q.end; else if (!['final', 'inbound', 'vector'].includes(f.phase)) { let b = ARR[0], bd = 1e9; for (const r of RUNWAYS) for (const e of [r.le, r.he]) { const F = this.final(e); if (F.D > 0 && Math.abs(angDiff(this.c.hdg, F.E.hdg)) < 40 && Math.abs(F.y) < F.D * 0.3 && Math.abs(F.y) < bd) { bd = Math.abs(F.y); b = e; } } f.rwy = b; }
    f.res = null; const { D } = this.final(), L = this.landing(); f.phase = 'final'; f.air = true;
    if (L.ok && D > 0 && D < 12500) return this.clearLand();
    if (!L.ok) return { say: this.line('cont', this.vars(stn, { n: dig(L.n), why: L.why })) };
    return { say: this.line('landFar', this.vars(stn, { n: dig(L.n) })) };
  },
  goAround(t, stn) { const f = this.f; if (this.c.onGround) return H.unknown.call(this, t, stn); Object.assign(f, { phase: 'departed', up: Math.max(LOW + 1000, Math.ceil(this.c.ft / 1000) * 1000), visual: false, leg: null, ils: false, va: null, res: null, pending: null, radar: false, req: { kind: 'approach', rwy: f.rwy } }); return { say: this.line('goAroundAck', this.vars(stn, { alt: lvl(f.up) })) }; },

  readback(t, stn) {
    const f = this.f, p = f.pending, r = this.checkReadback(t);
    if ((r.wrong || r.missing?.item === 'hold short') && (f.rbTries = (f.rbTries || 0) + 1) <= 1) {   // only a wrong number, or a runway to hold short of left out, is put right; once, then accepted
      const k = r.wrong || r.missing; const val = (q) => (q.item === 'heading' ? `heading ${dig(q.val)}` : `maintain ${lvl(+q.val)}`), fix = p.kind === 'vec' ? p.keys.map(val).join(', ') : k.item === 'hold short' ? `hold short of ${k.val}` : k.item === 'direction' ? `facing ${k.val}` : k.item === 'heading' ? `heading ${dig(k.val)}` : k.item === 'altitude' ? `maintain ${lvl(+k.val)}` : k.item === 'squawk' ? `squawk ${dig(k.val)}` : k.item.includes('runway') ? `runway ${rwy(k.val)}` : `${k.item} ${/\u2039/.test(k.val) ? k.val : S(k.val)}`;
      return { say: this.line(r.wrong ? 'rbWrong' : 'rbMissing', this.vars(stn, { fix, item: k.item })) };
    }
    f.pending = null; f.rbTries = 0;
    if (p.kind === 'clearance') { f.clr = true; f.phase = 'cleared'; return { say: this.line('rbCorrect', this.vars(stn, { next: pick([', report ready for start up', ', call for push and start', '', ', report ready']) })) }; }
    if (p.kind === 'freq' && f.phase === 'handoff') { f.phase = 'tower'; return null; }
    return null;   // routine readbacks need no answer
  },
};
AtcBrain.prototype.nowSay = function () { const f = this.f; return { new: 'call when ready to copy your clearance', cleared: 'call for push when ready', startup: 'call for push when ready', push: 'call for taxi when ready', taxi: 'continue as cleared', handoff: 'continue to the runway', tower: 'continue to the runway', luw: 'stand by for take off', takeoff: 'you are cleared for take off', land: 'you are cleared to land' }[f.phase] || 'continue'; };

// clearance details, kept for the flight
AtcBrain.prototype.clrVars = function () { const f = this.f; return { dest: S(f.dest), sid: f.sidSay || `flight plan route`, alt: f.alt || lvl(firstAlt()), sq: dig(f.sq) }; };
AtcBrain.prototype.giveClearance = function (stn) {
  const f = this.f; const [fx, n, l] = this.gen.sid();
  f.sidSay = US ? `${fx} ${dig(n)}` : `${fx} ${dig(n)} ${l}`; f.alt = lvl(firstAlt());
  f.sq = String(int(1, 6)) + int(0, 7) + int(0, 7) + int(0, 7);
  this.expect('clearance', [['squawk', f.sq, `\\b${f.sq}\\b`, 'num'], ['runway', f.rwy, RW(f.rwy), 'num'], ['destination', f.dest, f.dest.toLowerCase().slice(0, 4), false]]);
  return { say: this.line('clearance', this.vars(stn, this.clrVars())) };
};
// a destination said on its own after "say destination"
const baseUnknown = H.unknown;
H.unknown = function (t, stn) { const c = cityIn(t); if (c && this.f.askedDest && !this.f.clr) { this.f.dest = c; this.f.askedDest = false; return this.giveClearance(stn); } return baseUnknown.call(this, t, stn); };
H.contact = ((base) => function (t, stn) { const c = cityIn(t); if (c && this.f.askedDest && !this.f.clr) return H.unknown.call(this, t, stn); return base.call(this, t, stn); })(H.contact);
