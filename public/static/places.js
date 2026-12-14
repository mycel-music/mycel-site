/* Where a mix or live set was recorded: four fields of a release, used only while its kind is 'mix' — event (the party
   or night), venue (the club or place), venue_city (free text) and venue_country (an ISO 3166-1 two-letter code, or
   empty). `label` is a record label for every kind.

   One file for both sides, like look.js: the Worker imports it to check a country and to write the place into the
   page it serves, and the page loads it (loadSite()) for its lists and forms. Only the codes live here; their names
   come from the browser's own Intl.DisplayNames. */

export const PLACE_FIELDS = ['event', 'venue', 'venue_city', 'venue_country'];

/* ISO 3166-1 alpha-2, the officially assigned codes */
export const COUNTRIES = ('AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ ' +
  'CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE ' +
  'GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP ' +
  'KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE ' +
  'NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL ' +
  'SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS ' +
  'YE YT ZA ZM ZW').split(' ');
const KNOWN = new Set(COUNTRIES);

/* what a typed or sent country becomes: '' or a known code; null when it is neither */
export const countryCode = v => { const c = String(v ?? '').trim().toUpperCase(); return !c ? '' : KNOWN.has(c) ? c : null; };

let names;
export const countryName = c => {
  if (!c) return '';
  try { names ||= new Intl.DisplayNames(['en'], { type: 'region' }); return names.of(c) || c; } catch { return c; }
};

/* "Club, City" as it was often typed into one field: the text before the last comma and the text after it. null when
   there is no comma with something on both sides, or the last part holds a digit (a catalogue number, a year). Only
   offered as a choice (the old mix's question in app.js), never applied by itself. */
export const venueCity = s => { const t = String(s ?? '').trim(), i = t.lastIndexOf(','), v = t.slice(0, i).trim(), c = t.slice(i + 1).trim();
  return i > 0 && v && c && !/\d/.test(c) ? { venue: v, venue_city: c } : null; };

/* the place of a mix as one line: "Night · Club, City, Country"; '' for anything that is not a mix */
export const placeOf = p => !p || p.kind !== 'mix' ? '' :
  [p.event, [p.venue, p.venue_city, countryName(p.venue_country)].filter(Boolean).join(', ')].filter(Boolean).join(' · ');
