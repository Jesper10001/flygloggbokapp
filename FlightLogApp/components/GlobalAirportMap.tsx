// Global flygplatskarta med level-of-detail-klustring (Apple Maps via
// react-native-maps). Zoomnivån (region.latitudeDelta) avgör vad som visas:
//   utzoomad   → en FLAGG-pin per LAND med antal
//   inzoomad   → enskilda blå PLUPPAR (viewport-filtrerat)
//   mer inzoom → pluppar + ICAO-etikett
//
// 34k flygplatser kan inte renderas samtidigt — därför aggregat + viewport-cap.

import { useMemo, useRef, useState, useEffect, type ReactNode } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, InteractionManager } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import MapView, { Marker, Polygon, Polyline, type Region, type MapType } from 'react-native-maps';
import { getRunwayGeo } from '../constants/runwayGeo';
import { RunwayOverlays } from './RunwayOverlays';
import { clusterIndexFor, regionToZoom, regionToBbox } from '../services/airportClusters';

// En post från supercluster: antingen ett kluster (properties.cluster) eller en flygplats (properties.row).
type ClusterFeature = { id?: number | string; geometry: { coordinates: [number, number] }; properties: any };
import { Colors } from '../constants/colors';
import { categoryColor, type FlightCat } from '../services/weather';
import { flagEmoji } from '../constants/continents';
import { getRunways } from '../utils/runways';
import { displayCode } from '../utils/airportCodes';
import { RoleTagStack } from './RoleTag';
import type { RoleKey } from '../utils/milAirbases';

// icao,name,country,region,lat,lon + berikning (airportmap.de): iata,alt,type,municipality,restriction.
// Berikningsfälten är optional så äldre 6-elements-konstruktioner (ex AirportMapWidget) fortsätter gälla.
// [icao, name, country, region, lat, lon, iata, alt, type, municipality, restriction, gps, undertyper (kommaseparerade koder)]
export type SeedRow = [string, string, string, string, number, number, string?, (number | null)?, string?, string?, string?, string?, string?];

// Dynamisk klustring (se inView): > FLAG_MIN flygplatser i en utzoomad vy (delta > 16) → land-flaggor; annars kluster
// som delas när man zoomar in (ensamma flygplatser visas enskilt). MARKER_CAP = högsta antal kluster/nålar som ritas samtidigt.
const FLAG_MIN = 300, MARKER_CAP = 150;
const INITIAL: Region = { latitude: 25, longitude: 5, latitudeDelta: 110, longitudeDelta: 110 };
// Markör-tak sätts per nivå nedan: pluppar = lätta native-nålar (tål många),
// ICAO-etiketter = egna vyer (tunga) → bara få på närmsta zoomen.

// initialRegion: ramar in en specifik vy (t.ex. en pilots besökta flygplatser i
// Wrapped). interactive=false låser gesterna (svep i Wrapped-storyn ska bläddra,
// inte panorera kartan).
// mode: 'auto' = nivå efter zoom (land → pluppar → pluppar+etikett). 'pins' = alltid
// enskilda pins + ICAO-etikett (för FÅ flygplatser, t.ex. besökta). 'country' = ALLTID
// land-flaggor oavsett zoom (för den stora 34k-databasen → byter aldrig till pins, kraschar ej).
export type RegionMarker = { key: string; label: string; count: number; lat: number; lon: number };

// Regionen som ramar in punkterna inom kartans yta minus padding (som fitToCoordinates, men så att glidningens
// längd går att styra med animateToRegion). null om kartans storlek inte är känd än.
function regionFitting(pts: { lat: number; lon: number }[], pad: { top: number; right: number; bottom: number; left: number }, W: number, H: number): Region | null {
  if (!pts.length || W <= 0 || H <= 0) return null;
  let la0 = 90, la1 = -90, lo0 = 180, lo1 = -180;
  for (const p of pts) { la0 = Math.min(la0, p.lat); la1 = Math.max(la1, p.lat); lo0 = Math.min(lo0, p.lon); lo1 = Math.max(lo1, p.lon); }
  const aw = Math.max(40, W - pad.left - pad.right), ah = Math.max(40, H - pad.top - pad.bottom);
  const k = Math.cos((((la0 + la1) / 2) * Math.PI) / 180) || 1;
  // Samma skala i båda led (meter per punkt): det led som kräver mest bestämmer
  const perPt = Math.max((la1 - la0) / ah, ((lo1 - lo0) * k) / aw, 0.0004);
  const latD = perPt * H, lonD = (perPt * W) / k;
  return {
    latitude: (la0 + la1) / 2 + ((pad.top - pad.bottom) / 2 / H) * latD,
    longitude: (lo0 + lo1) / 2 - ((pad.left - pad.right) / 2 / W) * lonD,
    latitudeDelta: latD, longitudeDelta: lonD,
  };
}

// Kamerakommandon som redan körts (nyckel). Modulnivå: överlever att kartan monteras om, så att ett gammalt kommando
// inte spelas upp igen efter en filterändring.
const CAM_DONE = new Set<string>();

export function GlobalAirportMap({ airports, initialRegion, interactive = true, mode = 'auto', onSelectAirport, onSelectCountry, selectedIcao, mapType = 'standard', focus, hideCountries, showLayerToggle, pins, pinCategory, hulls, regionShapes, regionMarkers, onSelectRegion, frameRegion, showCompass, compassTop, neighborShapes, neighborMarkers, onSelectNeighbor, clustering, clusterKey, onRegionChange, onFlagView, roleTagFor, fitTo, children, goldOutline, ownCompass, onHeading, camCmd, showsUser, reachShape, reachLines }: { airports: SeedRow[]; initialRegion?: Region; interactive?: boolean; mode?: 'auto' | 'pins' | 'country'; onSelectAirport?: (icao: string) => void; onSelectCountry?: (cc: string) => void; selectedIcao?: string; mapType?: MapType; focus?: SeedRow | null; hideCountries?: boolean; showLayerToggle?: boolean; pins?: SeedRow[]; pinCategory?: Map<string, FlightCat | null>; hulls?: { latitude: number; longitude: number }[][]; regionShapes?: { key: string; rings: { latitude: number; longitude: number }[][] }[]; regionMarkers?: RegionMarker[]; onSelectRegion?: (key: string) => void; frameRegion?: Region; showCompass?: boolean; compassTop?: number; neighborShapes?: { key: string; rings: { latitude: number; longitude: number }[][] }[]; neighborMarkers?: RegionMarker[]; onSelectNeighbor?: (key: string) => void; clustering?: boolean; clusterKey?: string; onRegionChange?: (r: Region) => void;
  onFlagView?: (flags: boolean) => void; // kartan visar land-flaggor (true) eller kluster/nålar (false)
  roleTagFor?: (icao: string) => RoleKey[] | null; // Air Bases → Specific: basens roller (rollsymbolerna), annars null
  // Rama in punkter med marginaler (Visited airports: uppspelningen av senaste flygningen, mellan korten). Sätts den
  // till null igen glider kartan tillbaka till vyn den hade innan.
  // endAt: tillbaka med samma zoom men centrerat där (Visited airports: flygningen slutade på en annan flygplats).
  fitTo?: { key: string; pts: { lat: number; lon: number }[]; padding: { top: number; right: number; bottom: number; left: number }; endAt?: { lat: number; lon: number } | null; duration?: number; stay?: boolean } | null;
  children?: ReactNode; // extra lager inuti kartan (uppspelningens rutt, farkost, ringar)
  goldOutline?: { key: string; rings: { latitude: number; longitude: number }[][] } | null; // valt land (Visited airports)
  ownCompass?: boolean;                 // föräldern ritar kompassen själv (Global map) → ingen Apple-kompass/kompassros här
  onHeading?: (heading: number) => void; // kartans vridning i grader, löpande
  // Kamerakommando från föräldern (ny key = utför en gång): 'north' = norr uppåt + platt; 'fit' = rama in
  // punkterna och STANNA där (till skillnad från fitTo, som går tillbaka när den släpps).
  camCmd?: { key: string; kind: 'north' } | { key: string; kind: 'fit'; pts: { lat: number; lon: number }[]; padding: { top: number; right: number; bottom: number; left: number } }
    | { key: string; kind: 'region'; region: Region; ms?: number } | null;
  showsUser?: boolean;                  // iOS egen blå prick för din position
  // Reach (2026-11-29): räckviddens form och raka vägen till flygplatserna inom räckhåll (strong = den valda).
  reachShape?: { latitude: number; longitude: number }[];
  reachLines?: { key: string; coords: { latitude: number; longitude: number }[]; strong?: boolean; edge?: boolean }[];
}) {
  const mapRef = useRef<MapView>(null);
  const [region, setRegion] = useState<Region>(initialRegion ?? INITIAL);
  const [layer, setLayer] = useState<MapType>(mapType);
  useEffect(() => { setLayer(mapType); }, [mapType]); // följ extern mapType-prop (t.ex. visited-kartans satellitknapp)
  const [mapH, setMapH] = useState(0);   // kartans höjd i punkter → meter per punkt för banornas utzoomade läge
  const mapWRef = useRef(0);
  const [heading, setHeading] = useState(0); // kartans rotation (0 = norr uppåt) → styr kompassrosen
  const [pitch, setPitch] = useState(0);     // kartans lutning (0 = platt)
  // Pin-markörerna måste fångas (renderas) medan kartan initieras — i satellit/flyover hinner de
  // annars inte renderas och syns först efter att man panorerat. Spåra i ~2,5 s, frys sedan (prestanda).
  const [tracks, setTracks] = useState(true);
  useEffect(() => { const id = setTimeout(() => setTracks(false), 2500); return () => clearTimeout(id); }, [mapType]);
  const showPins = !!pins && pins.length > 0; // visa en exakt uppsättning flygplatser (filtrerat land)
  const prevRegionRef = useRef<Region | null>(null); // vy före fokus → återställs när kortet stängs
  const prevLayerRef = useRef<MapType | null>(null);

  // Aggregat per land (centroid + antal) — beräknas en gång.
  const byCountry = useMemo(() => {
    const ctry = new Map<string, { latSum: number; lonSum: number; count: number }>();
    for (const a of airports) {
      const lat = a[4], lon = a[5];
      if (!isFinite(lat) || !isFinite(lon)) continue;
      const cc = (a[2] || '').toUpperCase();
      const c = ctry.get(cc) ?? { latSum: 0, lonSum: 0, count: 0 };
      c.latSum += lat; c.lonSum += lon; c.count++; ctry.set(cc, c);
    }
    return [...ctry.entries()].map(([cc, v]) => ({ cc, lat: v.latSum / v.count, lon: v.lonSum / v.count, count: v.count }));
  }, [airports]);

  const delta = region.latitudeDelta;
  // Klustringsläget är DYNAMISKT (2026-11-18): det är antalet flygplatser i vyn (efter filtret) som avgör om land-
  // flaggorna visas, inte en fast zoomgrad: riktigt många i en utzoomad vy → flaggor, annars kluster som delas när man
  // zoomar in. Ett snävt filter (t.ex. Seaplane i Ryssland) syns alltså redan utzoomat som kluster/nålar och man kastas
  // inte tillbaka till flaggorna när man zoomar ut lite. Markörtaket (MARKER_CAP) skyddar mot krasch.
  const inView = useMemo(() => {
    if (!clustering) return 0;
    const [w, , e] = regionToBbox(region);
    const latMin = region.latitude - region.latitudeDelta / 2, latMax = region.latitude + region.latitudeDelta / 2;
    const span = e - w;
    let n = 0;
    for (const a of airports) {
      if (a[4] < latMin || a[4] > latMax) continue;
      if (span < 360 && ((((a[5] - w) % 360) + 360) % 360) > span) continue;
      if (++n > FLAG_MIN) break;   // räcker att veta att det är "många"
    }
    return n;
  }, [clustering, airports, region]);
  const flagView = clustering ? airports.length === 0 || (delta > 16 && inView > FLAG_MIN) : delta > 3.5;
  const level: 'country' | 'dots' | 'labels' =
    mode === 'country' ? 'country'
      : mode === 'pins' ? 'labels'
      : flagView ? 'country' : delta > 0.8 ? 'dots' : 'labels';
  const onFlagViewRef = useRef(onFlagView);
  onFlagViewRef.current = onFlagView;
  useEffect(() => { onFlagViewRef.current?.(level === 'country'); }, [level]);

  // Viewport-filtrerade enskilda flygplatser (bara på plupp-nivåerna).
  const dots = useMemo(() => {
    if (mode === 'pins') return airports; // få flygplatser → visa alla enskilt
    if (level !== 'dots' && level !== 'labels') return [];
    const latMin = region.latitude - region.latitudeDelta / 2 - 0.1;
    const latMax = region.latitude + region.latitudeDelta / 2 + 0.1;
    const lonMin = region.longitude - region.longitudeDelta / 2 - 0.1;
    const lonMax = region.longitude + region.longitudeDelta / 2 + 0.1;
    const out: SeedRow[] = [];
    const cap = level === 'labels' ? 70 : 350; // egna vyer (labels) hålls få; native-nålar tål fler
    for (const a of airports) {
      if (a[4] >= latMin && a[4] <= latMax && a[5] >= lonMin && a[5] <= lonMax) {
        out.push(a);
        if (out.length >= cap) break;
      }
    }
    return out;
  }, [airports, level, region, mode]);

  // ── Geografisk klustring (nytt läge; "pausar" land/region-drillen) ────────────
  // Land-översikten (delta > 3.5) är oförändrad; när man zoomat in tar klustringen över och delas
  // successivt i mindre kluster → till slut enskilda flygplatser. Bara zoom behövs för att navigera.
  const clusterIdx = useRef<any>(null);
  const [clusterReady, setClusterReady] = useState(false);
  const [clusterTick, setClusterTick] = useState(0); // ökar när indexet byggts (om) → klustren räknas om
  const [clusters, setClusters] = useState<ClusterFeature[]>([]);
  const clusterZoom = !!clustering && level !== 'country'; // klustring aktiv (inte i land-översikten)
  // Bygg klusterindexet LAT — först när man faktiskt zoomat in till klusternivå. Vid öppning står man på
  // världsvyn (land-flaggor), så bygget behövs inte då → kartan öppnas direkt utan att frysa JS-tråden.
  // Körs efter interaktionerna (runAfterInteractions) och bara EN gång per montering (ref-guard). Byggs
  // från `airports` (redan filtrerat i modalen) → klustren RESPEKTERAR filtret; clusterKey = filter-
  // signatur → clusterIndexFor cachar så att samma filter inte byggs om i onödan.
  // Ny flygplatslista (t.ex. när datan laddats klart efter att kartan öppnats) → indexet byggs om. Utan detta
  // fastnade ett index byggt på en tom lista, och inzoomat förbi flaggorna var kartan tom (fixat 2026-11-19).
  const builtFor = useRef(-1); // antal flygplatser indexet byggdes av (samma filter + samma antal = samma lista)
  useEffect(() => {
    if (!clustering || !clusterZoom || !airports.length) return;
    if (clusterIdx.current && builtFor.current === airports.length) return;
    let alive = true;
    const task = InteractionManager.runAfterInteractions(() => {
      if (!alive) return;
      try { clusterIdx.current = clusterIndexFor(airports, clusterKey ?? ''); builtFor.current = airports.length; setClusterReady(true); setClusterTick((t) => t + 1); } catch {}
    });
    return () => { alive = false; task.cancel(); };
  }, [clustering, clusterZoom, airports.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!clusterZoom || !clusterIdx.current) { setClusters([]); return; } // lämna klusternivån → töm direkt
    // DEBOUNCE: vid SNABB zoom/panorering avfyras region-ändringar tätt. Utan detta beräknas klustren om
    // för varje delsteg → pluppar mount/unmount:as i snabb följd (markör-churn) → Apple Maps kraschar,
    // särskilt vid snabb utzoomning. Vänta tills vyn lugnat sig (140 ms) och beräkna EN gång.
    const id = setTimeout(() => {
      // Vanliga kluster även när filtret är snävt: nålar som skulle ligga ovanpå varandra slås ihop (2026-11-19; förut
      // visades ≤ 80 flygplatser i vyn alltid enskilt, och Specific-symbolerna överlappade). Ensamma visas ändå enskilt.
      const z = regionToZoom(region);
      try { setClusters(clusterIdx.current.getClusters(regionToBbox(region), z) as ClusterFeature[]); }
      catch { setClusters([]); }
    }, 140);
    return () => clearTimeout(id);
  }, [clusterZoom, region, clusterReady, inView, clusterTick]);
  // iOS rasteriserar egna markörvyer bara medan tracksViewChanges=true → tick när klustren ändras.
  useEffect(() => {
    if (!clusterZoom || !clusters.length) return;
    setTracks(true);
    const id = setTimeout(() => setTracks(false), 800);
    return () => clearTimeout(id);
  }, [clusters, clusterZoom]);

  // Tryck på ett kluster → zooma in så det expanderar (delas i mindre kluster/flygplatser).
  const zoomToCluster = (c: ClusterFeature) => {
    const idx = clusterIdx.current;
    if (!idx) return;
    const [lon, lat] = c.geometry.coordinates;
    let z = regionToZoom(region) + 2;
    try { z = Math.min(16, idx.getClusterExpansionZoom(Number(c.id))); } catch {}
    const d = Math.max(0.008, 360 / Math.pow(2, z));
    mapRef.current?.animateToRegion({ latitude: lat, longitude: lon, latitudeDelta: d, longitudeDelta: d }, 400);
  };
  const fmtCount = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n));

  // Landningsbanor ritas ENDAST för den flygplats man tryckt på (focus → inforuta + inzoomning).
  // Gejtat på focus, INTE på zoom/region → inget räknas om eller re-renderas under zoom/panorering,
  // vilket tidigare fick Apple Maps att krascha. PoC: bara ICAO som finns i RUNWAY_GEO (ESSA).
  const runwayList = useMemo(() => (focus?.[0] ? getRunwayGeo(focus[0]) : []), [focus]);
  const showRunwayLabels = runwayList.length > 0;

  // En spårnings-tick när en flygplats fokuseras så iOS rasteriserar de roterade etikett-vyerna.
  useEffect(() => {
    if (!focus) return;
    setTracks(true);
    const id = setTimeout(() => setTracks(false), 2000);
    return () => clearTimeout(id);
  }, [focus]);

  // Selektion (visited): guld-overlay-boxen byter ICAO-text mellan val → tick så iOS ombildar den.
  useEffect(() => {
    if (!selectedIcao) return;
    setTracks(true);
    const id = setTimeout(() => setTracks(false), 1200);
    return () => clearTimeout(id);
  }, [selectedIcao]);

  // Nya markörer som dyker upp (panorering/drill/nivåbyte) måste rasteriseras av iOS, annars kan
  // deras träffyta hamna fel → de går inte att trycka på / kartan känns låst. Tick tracks=true en
  // kort stund när det renderade setet ändras.
  useEffect(() => {
    setTracks(true);
    const id = setTimeout(() => setTracks(false), 800);
    return () => clearTimeout(id);
  }, [dots, level, pins]);

  // Vald flygplats (för guld-markeringen) — finns bara i pins/labels-läget.
  const selRow = useMemo(
    () => (selectedIcao ? dots.find((a) => a[0] === selectedIcao) : undefined),
    [dots, selectedIcao],
  );

  // Platta ut region-/grann-ytor till [{nyckel, ring}] (nyckel per ring → hela ytan klickbar) med
  // hårt tak (kraschsäkerhet). Löv-konturen (hulls) ritas separat, ej klickbar.
  type FlatPoly = { key: string; ring: { latitude: number; longitude: number }[] };
  const regionPolys = useMemo<FlatPoly[]>(() => {
    const out: FlatPoly[] = [];
    for (const sh of regionShapes ?? []) for (const ring of sh.rings) if (ring.length >= 3) { out.push({ key: sh.key, ring }); if (out.length >= 240) return out; }
    return out;
  }, [regionShapes]);
  const neighborPolys = useMemo<FlatPoly[]>(() => {
    const out: FlatPoly[] = [];
    for (const sh of neighborShapes ?? []) for (const ring of sh.rings) if (ring.length >= 3) { out.push({ key: sh.key, ring }); if (out.length >= 70) return out; }
    return out;
  }, [neighborShapes]);

  // fitTo: spara vyn före inramningen och lämna tillbaka den efteråt.
  const beforeFitRef = useRef<Region | null>(null);
  const regionRef = useRef<Region>(region);
  regionRef.current = region;
  const fitKey = fitTo?.key ?? null;
  const endAtRef = useRef<{ lat: number; lon: number } | null>(null);
  endAtRef.current = fitTo ? fitTo.endAt ?? null : endAtRef.current;
  // stay (Play klar): släppt inramning går INTE tillbaka; kameran glider i stället vidare till fokus (ankomsten)
  const stayRef = useRef(false);
  stayRef.current = fitTo ? !!fitTo.stay : stayRef.current;
  const glideFocusRef = useRef(false);
  useEffect(() => {
    if (fitTo) {
      if (!beforeFitRef.current) beforeFitRef.current = regionRef.current;
      const r = fitTo.duration ? regionFitting(fitTo.pts, fitTo.padding, mapWRef.current, mapH) : null;
      // Med duration (Play): egen, längre glidning; annars kartans vanliga inramning
      if (r) mapRef.current?.animateToRegion(r, fitTo.duration);
      else mapRef.current?.fitToCoordinates(fitTo.pts.map((p) => ({ latitude: p.lat, longitude: p.lon })), { edgePadding: fitTo.padding, animated: true });
    } else if (beforeFitRef.current && stayRef.current) {
      beforeFitRef.current = null;
      endAtRef.current = null;
      stayRef.current = false;
      glideFocusRef.current = true;
      setTimeout(() => { glideFocusRef.current = false; }, 400); // samma flygplats (rundflygning) → inget fokusbyte
    } else if (beforeFitRef.current) {
      const end = endAtRef.current;
      mapRef.current?.animateToRegion(end ? { ...beforeFitRef.current, latitude: end.lat, longitude: end.lon } : beforeFitRef.current, 650);
      beforeFitRef.current = null;
      endAtRef.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey]);

  // Guldkonturen tonas in mjukt (några steg) när landet väljs.
  const [outlineA, setOutlineA] = useState(0);
  const outlineKey = goldOutline?.key ?? null;
  useEffect(() => {
    setOutlineA(0);
    if (!outlineKey) return;
    const steps = [0.25, 0.5, 0.75, 1];
    const timers = steps.map((a, i) => setTimeout(() => setOutlineA(a), 250 + i * 130));
    return () => timers.forEach(clearTimeout);
  }, [outlineKey]);

  const zoomTo = (lat: number, lon: number, d: number, ms = 450) =>
    mapRef.current?.animateToRegion({ latitude: lat, longitude: lon, latitudeDelta: d, longitudeDelta: d }, ms);

  // Kompassros → återställ norr uppåt + platt vy (behåll center/zoom).
  const resetNorth = async () => {
    const cam = await mapRef.current?.getCamera().catch(() => undefined);
    if (cam) mapRef.current?.animateCamera({ ...cam, heading: 0, pitch: 0 }, { duration: 300 });
  };
  // Läs av rotation/lutning löpande (getCamera är async). Inflight-skydd → ingen anrops-hög vid
  // snabba region-ändringar; körs både under (onRegionChange) och efter (onRegionChangeComplete) gest.
  const camBusy = useRef(false);
  const onHeadingRef = useRef(onHeading);
  onHeadingRef.current = onHeading;
  // Kamerakommandon (Global map: kompassen, Min position och Types → närmaste bas). Varje kommando körs EN gång
  // (CAM_DONE, även om kartan monteras om vid en filterändring) och först när kartan är redo: en karta som just
  // monterats om tar inte emot animateToRegion innan onMapReady.
  const mapReady = useRef(false);
  const pendingCam = useRef<typeof camCmd>(null);
  const runCam = (cmd: NonNullable<typeof camCmd>) => {
    if (CAM_DONE.has(cmd.key)) return;
    CAM_DONE.add(cmd.key);
    if (cmd.kind === 'north') { resetNorth(); return; }
    if (cmd.kind === 'region') { mapRef.current?.animateToRegion(cmd.region, cmd.ms ?? 900); return; }
    mapRef.current?.fitToCoordinates(cmd.pts.map((p) => ({ latitude: p.lat, longitude: p.lon })), { edgePadding: cmd.padding, animated: true });
  };
  useEffect(() => {
    if (!camCmd) return;
    if (!mapReady.current) { pendingCam.current = camCmd; return; }
    runCam(camCmd);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camCmd?.key]);
  const syncCamera = () => {
    if (camBusy.current) return;
    camBusy.current = true;
    mapRef.current?.getCamera()
      .then((c) => { camBusy.current = false; if (c) { setHeading(c.heading || 0); setPitch(c.pitch || 0); onHeadingRef.current?.(c.heading || 0); } })
      .catch(() => { camBusy.current = false; });
  };

  // Vald flygplats (sök/lista) → zooma in så hela banan syns tydligt (satellit: skifta till satellit utan etiketter).
  // Zoomgrad skalas efter längsta rullbanan (~2.2× dess längd). När fokus stängs → återställ
  // föregående vy (region + lager) som fanns innan man valde flygplatsen.
  useEffect(() => {
    if (focus) {
      if (!prevRegionRef.current) { prevRegionRef.current = region; prevLayerRef.current = layer; }
      const longestM = getRunways(focus[0]).reduce((m, r) => Math.max(m, r.lengthM), 0);
      const km = longestM > 0 ? longestM / 1000 : 0.9;
      const delta = Math.min(0.11, Math.max(0.018, (km / 111) * 2.2));
      // Efter Play (landat): lång, mjuk glidning från landningsbilden till flygplatsvyn
      const glide = glideFocusRef.current;
      glideFocusRef.current = false;
      zoomTo(focus[4], focus[5], delta, glide ? 1400 : 450);
      // Kartläget (standard) stannar i kartläget: ett byte standard → satelliteFlyover nollställer
      // kameran på iOS (zoomen försvann, och utzoomningen avmarkerade flygplatsen direkt). Bara när man
      // redan står i satellit (hybridFlyover) byts lagret, och FÖRST efter att zoom-animationen körts
      // klart — ändras mapType under animationen avbryter iOS den.
      if (layer === 'standard' || layer === 'mutedStandard') return;
      const id = setTimeout(() => setLayer('satelliteFlyover'), glide ? 1500 : 550);
      return () => clearTimeout(id);
    } else if (prevRegionRef.current) {
      const p = prevRegionRef.current, pl = prevLayerRef.current;
      prevRegionRef.current = null; prevLayerRef.current = null;
      // Återställ föregående vy BARA om man fortfarande är kvar nära fokus-zoomen (dvs stängde via
      // X-knappen). Har man zoomat ut (auto-avmarkering) ska kartan stanna där man är – inte zooma
      // in igen. Fokus-zoomen har delta ≤ 0.11; auto-avmarkering sker vid delta > 2.5.
      if (region.latitudeDelta <= 0.5) mapRef.current?.animateToRegion(p, 450);
      const id = setTimeout(() => { if (pl) setLayer((cur) => (cur === pl ? cur : pl)); }, 550);
      return () => clearTimeout(id);
    }
  }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps

  // All inramning i land/drill-läget styrs av frameRegion (byts bara vid NAVIGERING, ej vid
  // filterändring) → kartan stannar kvar på samma plats när man redigerar filter.
  useEffect(() => {
    if (frameRegion) mapRef.current?.animateToRegion(frameRegion, 550);
  }, [frameRegion]);

  return (
    <View style={{ flex: 1 }} onLayout={(e) => { setMapH(e.nativeEvent.layout.height); mapWRef.current = e.nativeEvent.layout.width; }}>
    <MapView
      ref={mapRef}
      style={{ flex: 1 }}
      initialRegion={initialRegion ?? INITIAL}
      onMapReady={() => { mapReady.current = true; const c = pendingCam.current; pendingCam.current = null; if (c) runCam(c); }}
      onRegionChange={syncCamera}
      onRegionChangeComplete={(r) => { setRegion(r); syncCamera(); onRegionChange?.(r); }}
      mapType={layer}
      userInterfaceStyle="dark"
      scrollEnabled={interactive}
      zoomEnabled={interactive}
      rotateEnabled={interactive}
      pitchEnabled={interactive}
      showsBuildings
      showsPointsOfInterests={false}
      showsCompass={interactive && !showCompass && !ownCompass}
      showsUserLocation={!!showsUser}
      showsMyLocationButton={false}
      toolbarEnabled={false}
    >
      {/* Grann-ytor (kringliggande länder/regioner): FYLLD dämpad cyan, HELA ytan klickbar → hoppa dit
          (inte bara chippen). tappable-polygonen träffar hela geometrin oavsett fyllnadsopacitet. */}
      {neighborPolys.map(({ key, ring }, i) => (
        <Polygon key={`nb-${key}-${i}`} coordinates={ring} tappable onPress={() => onSelectNeighbor?.(key)}
          fillColor="rgba(103,232,249,0.12)" strokeColor="rgba(103,232,249,0.5)" strokeWidth={1} />
      ))}

      {/* Aktuell nod (löv): BARA kontur (ingen fyllning → cyan täcker inte flygplatserna), EJ klickbar
          — man är redan här. Exakta gränser (borders.json) eller convex-hull-fallback. Tak för säkerhet. */}
      {hulls && hulls.slice(0, 240).map((ring, i) => ring.length >= 3 && (
        <Polygon key={`hull-${i}`} coordinates={ring} fillColor="rgba(0,0,0,0)" strokeColor="rgba(103,232,249,0.85)" strokeWidth={1.5} />
      ))}

      {/* Delregioner (gren): kontur per delnod, HELA ytan klickbar → borra ner (inte bara chippen). */}
      {regionPolys.map(({ key, ring }, i) => (
        <Polygon key={`rs-${key}-${i}`} coordinates={ring} tappable onPress={() => onSelectRegion?.(key)}
          fillColor="rgba(0,0,0,0)" strokeColor="rgba(103,232,249,0.85)" strokeWidth={1.5} />
      ))}

      {/* Reach: formen (fylld svagt cyan) och raka vägen till flygplatserna inom räckhåll; den valda tydligast. */}
      {reachShape && reachShape.length > 2 && (
        <Polygon key="reach-shape" coordinates={reachShape} fillColor="rgba(0,200,232,0.09)" strokeColor="rgba(0,200,232,0.95)" strokeWidth={1.6} zIndex={1} />
      )}
      {reachLines?.map((l) => (
        <Polyline key={`reach-${l.key}`} coordinates={l.coords} zIndex={l.strong ? 4 : 2}
          strokeColor={l.strong ? '#00C8E8' : l.edge ? 'rgba(255,184,48,0.7)' : 'rgba(127,230,245,0.45)'} strokeWidth={l.strong ? 3 : 1.2}
          lineDashPattern={l.edge && !l.strong ? [4, 4] : undefined} />
      ))}

      {/* Landningsbanor på faktisk plats, i verklig bredd och längd och i vädersidans stil (asfalt, kantlinje,
          tröskelstreck, mittlinje, bannumret innanför tröskeln). Korsande banor bildar en yta. Syns när man
          zoomat in på flygplatsen. Inga måttetiketter (användarens val 2026-11-16). */}
      {focus && runwayList.length > 0 && <RunwayOverlays runways={runwayList} tracks={tracks} id={focus[0]} outline
        mpp={mapH > 0 ? (region.latitudeDelta * 111320) / mapH : null} heading={heading} />}

      {level === 'country' && !hideCountries && !showPins && byCountry.map((c) => (
        <Marker
          key={`ctry-${c.cc}`}
          coordinate={{ latitude: c.lat, longitude: c.lon }}
          onPress={() => onSelectCountry ? onSelectCountry(c.cc) : zoomTo(c.lat, c.lon, 3.5)}
          anchor={{ x: 0.5, y: 0.5 }}
          tracksViewChanges={tracks}
        >
          <View style={s.flagPin}>
            <Text style={s.flagEmoji}>{flagEmoji(c.cc)}</Text>
            <Text style={s.flagCount}>{c.count}</Text>
          </View>
        </Marker>
      ))}

      {/* ── Geografiska kluster (klustringsläge) ── kluster-plupp med antal (tap = zooma in så det delas)
          + enskilda flygplatser när klustret är litet nog. Bara zoom behövs för att navigera. */}
      {clusterZoom && clusters.slice(0, MARKER_CAP).map((c) => {
        const [lon, lat] = c.geometry.coordinates;
        if (c.properties?.cluster) {
          return (
            <Marker key={`cl-${c.id}`} coordinate={{ latitude: lat, longitude: lon }} anchor={{ x: 0.5, y: 0.5 }} onPress={() => zoomToCluster(c)} tracksViewChanges={tracks}>
              <View style={s.clusterPin}><Text style={s.clusterCount}>{fmtCount(c.properties.point_count)}</Text></View>
            </Marker>
          );
        }
        const icao = c.properties?.icao as string;
        if (showRunwayLabels && icao === focus?.[0]) return null; // dölj ICAO-boxen under utritade banor
        return (
          // Samma oval-ICAO-pin som region-drillen (icaoPin) → enhetlig presentation + kompakt
          // träffyta så onPress fyrar tillförlitligt (multi-element labelChip+dot missade tryck i RN-maps 1.27).
          <Marker key={`ca-${icao}`} coordinate={{ latitude: lat, longitude: lon }} anchor={{ x: 0.5, y: 0.5 }} tracksViewChanges={tracks}
            onPress={onSelectAirport ? () => onSelectAirport(icao) : undefined}>
            {/* Air Bases → Specific: basens rollsymboler (staplade vid flera roller) i stället för ICAO-etiketten. */}
            {(() => { const roles = roleTagFor?.(icao); return roles ? <RoleTagStack roles={roles} selected={icao === focus?.[0]} />
              : <View style={s.icaoPin}><Text style={s.icaoPinTxt}>{displayCode(icao)}</Text></View>; })()}
          </Marker>
        );
      })}

      {/* Pluppar = lätta native-nålar (tål hundratals utan att krascha). Tap → ICAO+namn. */}
      {!clustering && !showPins && level === 'dots' && dots.map((a) => (
        <Marker
          key={a[0]}
          coordinate={{ latitude: a[4], longitude: a[5] }}
          pinColor="#3b82f6"
          title={a[0]}
          description={a[1]}
        />
      ))}

      {/* Närmsta zoomen: blå plupp PÅ flygplatsen + ICAO-etikett ovanför (egna vyer, hålls
          få via cap). Symmetrisk kolumn [etikett][plupp][spacer] → ankaret (mitten) hamnar
          exakt på pluppen, inte på texten. */}
      {!clustering && !showPins && level === 'labels' && dots.map((a) => (
        // Hoppa över ICAO-boxen för den flygplats vars banor ritas ut (chippen skymmer annars banan).
        (showRunwayLabels && a[0] === focus?.[0]) ? null : (
        <Marker
          key={a[0]}
          coordinate={{ latitude: a[4], longitude: a[5] }}
          anchor={{ x: 0.5, y: 0.5 }}
          tracksViewChanges={tracks}
          title={onSelectAirport ? undefined : a[0]}
          description={onSelectAirport ? undefined : a[1]}
          onPress={onSelectAirport ? () => onSelectAirport(a[0]) : undefined}
        >
          {/* Oval-ICAO-pin (samma som region-drill + kluster) → enhetlig look + pålitlig träffyta. */}
          <View style={s.icaoPin}><Text style={s.icaoPinTxt}>{displayCode(a[0])}</Text></View>
        </Marker>
        )
      ))}

      {/* Vald flygplats: SEPARAT overlay-markör som lägger en guld-glödande ICAO-box exakt över
          bas-boxen → ser ut som att boxens kant tänds guld (istället för en separat guldprick).
          Konstant key → bas-markörerna rörs aldrig (ingen churn/krasch); bara denna box ombildas. */}
      {!clustering && level === 'labels' && selRow && !(showRunwayLabels && selRow[0] === focus?.[0]) && (
        <Marker
          key={`sel-${selRow[0]}`}
          coordinate={{ latitude: selRow[4], longitude: selRow[5] }}
          anchor={{ x: 0.5, y: 0.5 }}
          tracksViewChanges={tracks}
          zIndex={1000}
          onPress={onSelectAirport ? () => onSelectAirport(selRow[0]) : undefined}
        >
          <View style={[s.icaoPin, s.icaoPinSel]}><Text style={s.icaoPinTxt}>{displayCode(selRow[0])}</Text></View>
        </Marker>
      )}

      {/* Filtrerat land: filtrerade flygplatser som ICAO-boxar (samma stil som landsflaggan). Tak
          för att inte krascha Apple Maps med för många egna markörvyer. */}
      {!clustering && showPins && pins!.slice(0, 180).map((a) => (
        // Dölj ICAO-boxen för den flygplats vars banor ritas ut (chippen skymmer annars banan).
        (showRunwayLabels && a[0] === focus?.[0]) ? null : (
        <Marker
          key={a[0]}
          coordinate={{ latitude: a[4], longitude: a[5] }}
          anchor={{ x: 0.5, y: 0.5 }}
          tracksViewChanges={tracks}
          onPress={onSelectAirport ? () => onSelectAirport(a[0]) : undefined}
        >
          {pinCategory
            // Väderläge: färgkodad prick per kategori (grön/blå/röd/lila), ingen ICAO-etikett.
            ? <View style={[s.wxPin, { backgroundColor: categoryColor((pinCategory.get(a[0]) ?? 'VFR')) }]} />
            : <View style={s.icaoPin}><Text style={s.icaoPinTxt}>{displayCode(a[0])}</Text></View>}
        </Marker>
        )
      ))}

      {/* Region-drill: text-chip (etikett + antal) per delnod → tryck borrar ner. */}
      {regionMarkers && regionMarkers.slice(0, 60).map((m) => (
        <Marker
          key={`${m.key}:${m.count}`}
          coordinate={{ latitude: m.lat, longitude: m.lon }}
          anchor={{ x: 0.5, y: 0.5 }}
          tracksViewChanges={tracks}
          onPress={onSelectRegion ? () => onSelectRegion(m.key) : undefined}
        >
          <View style={s.regionChip}>
            <Text style={s.regionChipLabel} numberOfLines={2}>{m.label}</Text>
            <Text style={s.regionChipCount}>{m.count}</Text>
          </View>
        </Marker>
      ))}

      {/* Grann-gränser: dämpad klickbar chip (land/region) → tryck hoppar dit. */}
      {neighborMarkers && neighborMarkers.slice(0, 10).map((m) => (
        <Marker
          key={`nb:${m.key}`}
          coordinate={{ latitude: m.lat, longitude: m.lon }}
          anchor={{ x: 0.5, y: 0.5 }}
          tracksViewChanges={tracks}
          onPress={onSelectNeighbor ? () => onSelectNeighbor(m.key) : undefined}
        >
          <View style={s.neighborChip}>
            <Text style={s.neighborChipLabel} numberOfLines={1}>{m.label}</Text>
          </View>
        </Marker>
      ))}

      {/* Sökt/vald flygplats: samma ICAO-box men med guld-glödande kant (istället för guldprick under).
          Döljs i pins-läge (filter), och när banor ritas ut (banorna räcker då som markör). */}
      {focus && !showPins && !showRunwayLabels && (
        <Marker
          key={`foc-${focus[0]}`}
          coordinate={{ latitude: focus[4], longitude: focus[5] }}
          anchor={{ x: 0.5, y: 0.5 }}
          tracksViewChanges={tracks}
          zIndex={1000}
          onPress={onSelectAirport ? () => onSelectAirport(focus[0]) : undefined}
        >
          {(() => { const roles = roleTagFor?.(focus[0]); return roles ? <RoleTagStack roles={roles} selected />
            : <View style={[s.icaoPin, s.icaoPinSel]}><Text style={s.icaoPinTxt}>{displayCode(focus[0])}</Text></View>; })()}
        </Marker>
      )}
      {/* Valt land: guldkontur med ett svagt sken under (rundade hörn och fogar). */}
      {goldOutline && outlineA > 0 && goldOutline.rings.map((ring, i) => (
        <Polyline key={`go-glow-${outlineKey}-${i}`} coordinates={ring} strokeColor={`rgba(255,184,48,${(0.22 * outlineA).toFixed(3)})`} strokeWidth={7} lineCap="round" lineJoin="round" zIndex={2} />
      ))}
      {goldOutline && outlineA > 0 && goldOutline.rings.map((ring, i) => (
        <Polyline key={`go-${outlineKey}-${i}`} coordinates={ring} strokeColor={`rgba(255,200,87,${(0.95 * outlineA).toFixed(3)})`} strokeWidth={2} lineCap="round" lineJoin="round" zIndex={3} />
      ))}
      {children}
    </MapView>

    {/* Kompassros — uppe till höger (under X-knappen i modalen). Alltid synlig på interaktiv karta;
        roterar med kartan och återställer norr uppåt + platt vy vid tryck (som Apple Kartor). */}
    {showCompass && interactive && (
      <TouchableOpacity onPress={resetNorth} activeOpacity={0.85} style={[s.compass, { top: compassTop ?? 60 }]}>
        <Ionicons name="compass" size={26} color="#fff" style={{ transform: [{ rotate: `${-heading}deg` }] }} />
      </TouchableOpacity>
    )}

    {/* Lager-växlare (karta ⇄ satellit) — samma placering/stil som albumkartan */}
    {showLayerToggle && (
      <TouchableOpacity
        onPress={() => setLayer((m) => (m === 'satellite' ? 'standard' : 'satellite'))}
        activeOpacity={0.85}
        style={s.layerBtn}
      >
        <Ionicons name="layers" size={15} color="#fff" />
        <Text style={s.layerTxt}>{layer === 'satellite' ? 'Satellite' : layer === 'hybrid' ? 'Hybrid' : 'Map'}</Text>
      </TouchableOpacity>
    )}
    </View>
  );
}

const s = StyleSheet.create({
  // Bana-etiketter: vit text med mörk skugga → läsbar mot den mörka asfaltsremsan/satelliten.
  flagPin: {
    flexDirection: 'row', alignItems: 'center', gap: 3,
    backgroundColor: 'rgba(15,22,38,0.92)', borderRadius: 9,
    borderWidth: 1, borderColor: Colors.primary,
    paddingLeft: 3, paddingRight: 6, paddingVertical: 2,
  },
  flagEmoji: { fontSize: 11 },
  flagCount: { color: '#FFFFFF', fontSize: 8.5, fontWeight: '800' },
  // Kluster-plupp: cyan cirkel med antal (tap → zooma in så klustret delas).
  // Kluster-pin i samma stil som ICAO-boxarna (mörk botten, cyan kant, vit text).
  // 2026-11-19: ~30 % mindre än förut (34×28 → 24×20) så att klustren inte dominerar kartan.
  clusterPin: {
    minWidth: 24, height: 20, borderRadius: 6.5, paddingHorizontal: 6,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(15,22,38,0.92)', borderWidth: 1.2, borderColor: Colors.primary,
  },
  clusterCount: { color: '#FFFFFF', fontSize: 9, fontWeight: '800', fontFamily: 'Menlo', letterSpacing: 0.2, fontVariant: ['tabular-nums'] },
  dot: {
    width: 12, height: 12, borderRadius: 6,
    backgroundColor: '#4f7cff', borderWidth: 1.5, borderColor: '#FFFFFF',
    marginVertical: 3,
  },
  layerBtn: {
    position: 'absolute', top: 12, right: 12,
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: 'rgba(6,11,22,0.82)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)',
    borderRadius: 10, paddingHorizontal: 11, paddingVertical: 8,
  },
  layerTxt: { color: '#fff', fontSize: 12, fontWeight: '700' },
  compass: {
    position: 'absolute', right: 12, width: 40, height: 40, borderRadius: 20,
    backgroundColor: 'rgba(15,22,38,0.9)', borderWidth: 0.5, borderColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center', justifyContent: 'center',
  },
  // Väder-prick: färgkodad kategori-plupp med mörk kant för kontrast mot både karta och satellit.
  wxPin: { width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: 'rgba(5,10,20,0.85)' },
  icaoPin: {
    backgroundColor: 'rgba(15,22,38,0.92)', borderRadius: 10,
    borderWidth: 1, borderColor: Colors.primary,
    paddingHorizontal: 7, paddingVertical: 3,
  },
  // Vald/fokuserad flygplats: samma box men med glödande guld-kant (ersätter den separata guldpricken).
  icaoPinSel: {
    borderColor: '#F5C84B', borderWidth: 1.5,
    shadowColor: '#F5C84B', shadowOpacity: 0.95, shadowRadius: 7, shadowOffset: { width: 0, height: 0 },
    elevation: 8,
  },
  icaoPinTxt: { color: '#fff', fontSize: 11, fontWeight: '800', fontFamily: 'Menlo', letterSpacing: 0.5 },
  regionChip: {
    flexDirection: 'row', alignItems: 'center', gap: 3,
    backgroundColor: 'rgba(8,20,28,0.94)', borderRadius: 8,
    borderWidth: 1, borderColor: '#67E8F9',
    paddingLeft: 5, paddingRight: 3, paddingVertical: 1.5,
  },
  regionChipLabel: { color: '#fff', fontSize: 9.5, fontWeight: '800', maxWidth: 110, textAlign: 'center' },
  regionChipCount: {
    color: '#062024', fontSize: 7.5, fontWeight: '900',
    backgroundColor: '#67E8F9', borderRadius: 6, paddingHorizontal: 4, paddingVertical: 0.5, overflow: 'hidden',
  },
  neighborChip: {
    backgroundColor: 'rgba(8,20,28,0.7)', borderRadius: 8,
    borderWidth: 1, borderColor: 'rgba(103,232,249,0.45)',
    paddingHorizontal: 7, paddingVertical: 2.5,
  },
  neighborChipLabel: { color: 'rgba(255,255,255,0.75)', fontSize: 9, fontWeight: '700', maxWidth: 102 },
});
