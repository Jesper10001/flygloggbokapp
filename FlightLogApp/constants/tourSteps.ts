// Blades introduction — en guidad rundtur i den RIKTIGA appen: sju stopp som spelas upp av sig själva.
// Ett kort längst ner beskriver stoppet, ett ljus (TourSpot) visar vad texten handlar om, och strecket i
// kortet fylls medan kortet visas. Paus stannar allt; pilarna hoppar ett stopp bakåt eller framåt.
// En sekvens för pilot, en för drönare och en för crew (2026-11-28). UI-texter = engelska och korta.
// Crew har ingen skanning, ingen bok och ingen delning: i stället visas 9-line, Fleet och Profiler.
//
// Fält per steg:
//   stop      — vilket av de sju stoppen steget hör till (strecken i kortet). Loggningsexemplet delar
//               stopp med "Log a flight".
//   seconds   — hur länge kortet visas innan rundturen går vidare själv (efter hur mycket det finns att läsa)
//   tab       — flikens route (får ha query: ?view=, ?expand=)
//   page      — sidan steget öppnar ovanpå fliken (bara Log flight); stängs när man lämnar steget
//   spots     — id på det som ska lysas upp (TourSpot). Syns inget av dem visas kortet ändå.
//   menu      — knappen som lyser "trycks" och dess val visas bredvid (skanningsknappen). Ritas av rundturen
//               själv: appens riktiga meny är en ruta som skulle lägga sig ovanpå kortet.
//   logDemo   — Log flight fyller själv i ett kort exempel; kortet ersätts av en smal bildtextrad och
//               rundturen går vidare när exemplet är klart
//   focusToday— loggboken: fäll ut exempelradens månad
//   final     — sista stoppet: "You're ready" med nästa steg. Här stannar uppspelningen.
//   focusLatest — loggboken: fäll ut månaden med den senaste flygningen (rundturen för en mottagen loggbok)
//
// "logbook" (2026-12-01, "Test user tour"): rundturen för den som tagit emot en hel loggbok (services/logbookShare).
// Inga exempel: texterna fylls med användarens egna siffror ({flights}, {hours} …, services/logbookPackage tourVars).

import { TOUR_EXAMPLE_ID } from './tourDemoData';

export type TourMode = 'pilot' | 'drone' | 'crew' | 'logbook';

export interface TourStep {
  key: string;
  stop: number;
  title: string;
  body: string;
  seconds: number;
  tab: string;
  page?: string;
  spots?: string[];
  menu?: boolean;
  logDemo?: boolean;
  focusToday?: boolean;
  focusLatest?: boolean;
  final?: boolean;
}

export const TOUR_STOPS = 7;
/** Ungefärlig längd, som frågan efter onboarding lovar ("Take the 90-second tour?"). */
export const TOUR_SECONDS = 90;

export const TOURS: Record<TourMode, TourStep[]> = {
  pilot: [
    { key: 'dashboard', stop: 1, seconds: 8, tab: '/(tabs)', spots: ['dash-stats'],
      title: 'Your flying at a glance',
      body: 'Your total hours, this year so far and your recent workload. Everything here updates the moment you log a flight.' },
    { key: 'logflight', stop: 2, seconds: 6, tab: '/(tabs)', spots: ['fab', 'dash-log'],
      title: 'Two ways to log a flight',
      body: 'Tap the B or Log flight when you land. Quicklog asks only for the route, the times and the aircraft.' },
    { key: 'logscan', stop: 2, seconds: 6, tab: '/(tabs)', spots: ['dash-scan'], menu: true,
      title: 'Or let Blades read it',
      body: 'The scan button fills in the flight from a photo of an ACARS printout or the flight log screen.' },
    { key: 'logdemo', stop: 2, seconds: 24, tab: '/(tabs)', page: '/flight/add', logDemo: true,
      title: 'Logging an example flight', body: '' },
    { key: 'share', stop: 3, seconds: 9, tab: '/(tabs)', spots: ['dash-share'],
      title: 'Share a flight',
      body: 'Send the flight to the pilot you flew with, and they log it in Blades with one tap. Hold the button to save the flight as a file instead.' },
    { key: 'logbook', stop: 3, seconds: 9, tab: '/(tabs)/log?view=list', focusToday: true, spots: [`logrow-p${TOUR_EXAMPLE_ID}`],
      title: 'It lands in your logbook',
      body: 'Newest first. Tap any flight to see or change it. The example disappears when the tour ends.' },
    { key: 'book', stop: 4, seconds: 11, tab: '/(tabs)/log?view=book', spots: ['book-spread'],
      title: 'A real logbook, kept for you',
      body: 'Book lays your flights out like paper pages, with totals carried forward and a PDF when you need one. Fleet keeps every aircraft you have flown.' },
    { key: 'insights', stop: 5, seconds: 10, tab: '/(tabs)/insights', spots: ['insights-top'],
      title: 'See where your flying is heading',
      body: 'When you reach your next hour mark, how far you are from your next licence, and records like your longest cross-country.' },
    { key: 'hours', stop: 6, seconds: 10, tab: '/(tabs)/settings?expand=import', spots: ['import-rows'],
      title: 'Already have hours? Bring them',
      body: 'Import a file from another logbook app or enter your totals by hand. Your stats update at once.' },
    { key: 'ready', stop: 7, seconds: 0, tab: '/(tabs)', final: true,
      title: "You're ready", body: '' },
  ],
  drone: [
    { key: 'dashboard', stop: 1, seconds: 8, tab: '/(tabs)/drone-dashboard', spots: ['dash-stats'],
      title: 'Your flying at a glance',
      body: 'Your total flight time, this year so far and your recent workload. Everything here updates as you log.' },
    { key: 'logflight', stop: 2, seconds: 6, tab: '/(tabs)/drone-dashboard', spots: ['fab', 'dash-log'],
      title: 'Two ways to log a flight',
      body: 'Tap the B or Log flight after you land. One session can hold several flights, so a day in the field is logged in one go.' },
    { key: 'logscan', stop: 2, seconds: 6, tab: '/(tabs)/drone-dashboard', spots: ['dash-scan'], menu: true,
      title: 'Or scan your flight log',
      body: 'The scan button reads the flight list in your drone app, from a screenshot or a photo, and logs every flight in it.' },
    { key: 'logdemo', stop: 2, seconds: 20, tab: '/(tabs)/drone-dashboard', page: '/drone-flight/add', logDemo: true,
      title: 'Logging an example session', body: '' },
    { key: 'logbook', stop: 3, seconds: 9, tab: '/(tabs)/drone-log?view=flights', focusToday: true, spots: [`logrow-d${TOUR_EXAMPLE_ID}`],
      title: 'It lands in your logbook',
      body: 'Newest first. Tap any session to see or change it. The example disappears when the tour ends.' },
    { key: 'book', stop: 4, seconds: 11, tab: '/(tabs)/drone-log?view=book', spots: ['book-spread'],
      title: 'A real logbook, kept for you',
      body: 'Book lays your flights out like paper pages, with totals carried forward and a PDF when you need one. Fleet keeps every drone you fly.' },
    { key: 'insights', stop: 5, seconds: 10, tab: '/(tabs)/drone-insights', spots: ['insights-top'],
      title: 'See how you fly',
      body: 'Your hours over time, how much is VLOS and BVLOS, and which drones and places you fly the most.' },
    { key: 'hours', stop: 6, seconds: 10, tab: '/(tabs)/drone-settings?expand=import', spots: ['import-rows'],
      title: 'Already have hours? Bring them',
      body: 'Scan a screenshot from your controller, import a file, or enter your totals by hand. Your stats update at once.' },
    { key: 'ready', stop: 7, seconds: 0, tab: '/(tabs)/drone-dashboard', final: true,
      title: "You're ready", body: '' },
  ],
  // Crew (helikopterbesättning): samma sju stopp och samma längd. Exemplet = ett nattpass med NVG och dörrskytte.
  crew: [
    { key: 'dashboard', stop: 1, seconds: 8, tab: '/(tabs)/crew-dashboard', spots: ['dash-stats'],
      title: 'Your flying at a glance',
      body: 'Your total flight time, this year so far and your workload over the last 14 days. It all updates the moment you log a flight.' },
    { key: 'logflight', stop: 2, seconds: 6, tab: '/(tabs)/crew-dashboard', spots: ['fab', 'dash-log'],
      title: 'Two ways to log a flight',
      body: 'Tap the B or Log flight when you land. Spin in the time, tap your seat and what you did.' },
    { key: 'nineline', stop: 2, seconds: 7, tab: '/(tabs)/crew-dashboard', spots: ['dash-9line'],
      title: 'Take a 9-line MEDEVAC',
      body: 'The 9-line button takes the request line by line. Read it back, then save or share it as an image. Nothing is kept in your logbook.' },
    { key: 'logdemo', stop: 2, seconds: 22, tab: '/(tabs)/crew-dashboard', page: '/crew-flight/add', logDemo: true,
      title: 'Logging an example flight', body: '' },
    { key: 'logbook', stop: 3, seconds: 9, tab: '/(tabs)/crew-log?view=list', focusToday: true, spots: [`logrow-c${TOUR_EXAMPLE_ID}`],
      title: 'It lands in your logbook',
      body: 'Newest first. The edge shows how the flight was split between missions. Tap a flight to see or change it. The example disappears when the tour ends.' },
    { key: 'fleet', stop: 4, seconds: 10, tab: '/(tabs)/crew-log?view=fleet', spots: ['crew-fleet'],
      title: 'Every helicopter you fly',
      body: 'Fleet keeps a card per type with your hours, NVG, rounds, hoists and drops. Add a type once and pick it with one tap when you log.' },
    { key: 'insights', stop: 5, seconds: 9, tab: '/(tabs)/crew-insights', spots: ['insights-top'],
      title: 'See where your hours go',
      body: 'Your total flight time for the period you choose. Below it, the hours bank splits your hours by seat, conditions, transport and missions.' },
    { key: 'profiles', stop: 5, seconds: 9, tab: '/(tabs)/crew-insights', spots: ['crew-profiles'],
      title: 'Your profiles, kept current',
      body: 'Time, cycles and rounds fired. The dot shows how long since you last did each one: green within 30 days, amber within 90.' },
    { key: 'hours', stop: 6, seconds: 10, tab: '/(tabs)/crew-settings?expand=import', spots: ['import-rows'],
      title: 'Already have hours? Bring them',
      body: 'Import a CSV or Excel file, Flygtidsuppföljning too, or backfill your earlier totals by hand. Your stats update at once.' },
    { key: 'ready', stop: 7, seconds: 0, tab: '/(tabs)/crew-dashboard', final: true,
      title: "You're ready", body: '' },
  ],
  // En mottagen loggbok ("Test user tour"): sju stopp genom användarens egen loggbok, utan exempel.
  logbook: [
    { key: 'welcome', stop: 1, seconds: 9, tab: '/(tabs)', spots: ['dash-stats'],
      title: 'Your logbook is in Blades',
      body: '{flights} flights and {hours} hours, from {firstDate} to {lastDate}. Everything you log from now on adds to it.' },
    { key: 'logbook', stop: 2, seconds: 9, tab: '/(tabs)/log?view=list', focusLatest: true, spots: ['logrow-p{latestId}'],
      title: 'Every flight, one by one',
      body: 'Newest first: {latestRoute} on {latestDateLong}. Tap any flight to see it or change it.' },
    { key: 'book', stop: 3, seconds: 10, tab: '/(tabs)/log?view=book', spots: ['book-spread'],
      title: 'Laid out like your paper logbook',
      body: 'Book shows your flights as pages, with totals carried forward. Export the pages as a PDF whenever you need them.' },
    { key: 'fleet', stop: 4, seconds: 9, tab: '/(tabs)/log?view=fleet', spots: ['pilot-fleet'],
      title: '{types} aircraft {typesWord} in your fleet',
      body: 'You have flown {topType} the most, {topTypeHours} hours. Tap a type to see its hours and photos.' },
    { key: 'airports', stop: 5, seconds: 10, tab: '/(tabs)', spots: ['dash-globe'],
      title: '{airports} airports visited',
      body: 'You have been to {topAirport} the most, {topAirportVisits} times. Tap the globe and choose Visited airports to see every one of them on the map.' },
    { key: 'insights', stop: 6, seconds: 10, tab: '/(tabs)/insights', spots: ['insights-top'],
      title: 'Where your flying is heading',
      body: '{night} hours at night and {pic} as PIC. Insights shows your next hour mark, how far you are from your next licence, and your records.' },
    { key: 'ready', stop: 7, seconds: 0, tab: '/(tabs)', final: true,
      title: 'Your logbook is ready', body: '' },
  ],
};
