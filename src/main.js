import { LngLatBounds, Map as MapLibreMap, Marker, NavigationControl, setWorkerUrl } from 'maplibre-gl';
import { gpsAccuracyStatus } from './gps-quality.js';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import './style.css';

setWorkerUrl(workerUrl);

let language = localStorage.getItem('truck-language-v1') === 'en' ? 'en' : 'fr';
let routeMode = localStorage.getItem('route-mode-v1') === 'car' ? 'car' : 'truck';
const tr = (french, english) => language === 'en' ? english : french;
document.documentElement.lang = language;

const montreal = [-73.5673, 45.5019];
const map = new MapLibreMap({
  container: 'map', center: montreal, zoom: 11.5, minZoom: 4, maxZoom: 18,
  style: {
    version: 8,
    sources: { osm: {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
    } },
    layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
  },
  attributionControl: true,
});
map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
let navigationFollow = true;
let navigationZoom = 18;
map.on('dragstart', (event) => {
  if (navigationActive && event.originalEvent) navigationFollow = false;
});
map.on('zoomend', (event) => {
  if (navigationActive && event.originalEvent) navigationZoom = map.getZoom();
});

const truckLayerToggle = document.querySelector('#truck-layer-toggle');
const mapViewToggle = document.querySelector('#map-view-toggle');
const truckLegend = document.querySelector('#truck-legend');
const truckLegendClose = document.querySelector('#truck-legend-close');
const trafficLayerToggle = document.querySelector('#traffic-layer-toggle');
const trafficLegend = document.querySelector('#traffic-legend');
const tomtomKey = import.meta.env.VITE_TOMTOM_API_KEY || '';
const routeSummaryDescription = (route) => {
  const mode = route.properties?.vehicleMode || routeMode;
  if (mode === 'car') return route.properties?.liveTraffic
    ? tr('Voiture · itinéraire le plus rapide · trafic en direct', 'Car · fastest route · live traffic')
    : tr('Voiture · itinéraire le plus rapide · sans trafic en direct', 'Car · fastest route · no live traffic');
  return route.properties?.officialCheck
    ? route.properties?.liveTraffic
      ? tr('Camion TomTom · circulation en direct · contrôle MTMD autour du trajet', 'TomTom truck routing · live traffic · MTMD check along route')
      : tr('Camion Valhalla · restrictions MTMD appliquées · trafic en direct non disponible', 'Valhalla truck routing · MTMD restrictions applied · live traffic unavailable')
    : tr('Calcul camion · vérification MTMD requise avant le démarrage', 'Truck route · MTMD verification required before starting');
};
const trafficTileUrl = (z, x, y, refreshedAt = 0) =>
  `https://api.tomtom.com/traffic/map/4/tile/flow/relative/${z}/${x}/${y}.png?key=${encodeURIComponent(tomtomKey)}&tileSize=256&refresh=${refreshedAt}`;
const incidentTileUrl = (z, x, y, refreshedAt = 0) =>
  `https://api.tomtom.com/traffic/map/4/tile/incidents/s3/${z}/${x}/${y}.png?key=${encodeURIComponent(tomtomKey)}&tileSize=256&refresh=${refreshedAt}`;
const mtmdTrafficTileUrl = (cacheKey = Math.floor(Date.now() / 600_000)) => `https://ws.mapserver.transports.gouv.qc.ca/swtq?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=chantiers_mtmdet,evenements&STYLES=&FORMAT=image/png&TRANSPARENT=true&SRS=EPSG:3857&BBOX={bbox-epsg-3857}&WIDTH=256&HEIGHT=256&refresh=${cacheKey}`;
map.once('load', () => {
  map.addSource('satellite-source', {
    type: 'raster',
    tiles: ['https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
    tileSize: 256,
    attribution: 'Imagery © Esri, Maxar, Earthstar Geographics, and the GIS User Community',
  });
  map.addLayer({ id: 'satellite-layer', type: 'raster', source: 'satellite-source', layout: { visibility: 'none' } });
  map.addSource('openfreemap-buildings', {
    type: 'vector', url: 'https://tiles.openfreemap.org/planet',
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> · <a href="https://openfreemap.org/">OpenFreeMap</a>',
  });
  map.addLayer({
    id: 'satellite-buildings-3d', type: 'fill-extrusion', source: 'openfreemap-buildings', 'source-layer': 'building',
    minzoom: 14.5, layout: { visibility: 'none' }, filter: ['!=', ['get', 'hide_3d'], true],
    paint: {
      'fill-extrusion-color': '#c9c2ae',
      'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 15, 0, 16, ['coalesce', ['get', 'render_height'], 8]],
      'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
      'fill-extrusion-opacity': 0.76,
    },
  });
  mapViewToggle.disabled = false;

  map.addSource('truck-network-source', {
    type: 'raster',
    tiles: [
      'https://ws.mapserver.transports.gouv.qc.ca/swtq?service=WMS&version=1.1.1&request=GetMap&layers=aq_camion&styles=default&format=image/png&transparent=true&srs=EPSG:3857&bbox={bbox-epsg-3857}&width=256&height=256',
    ],
    tileSize: 256,
    attribution: '© <a href="https://www.donneesquebec.ca/recherche/dataset/reseau-camionnage">Réseau de camionnage · MTMD Québec</a>',
  });
  map.addLayer({
    id: 'truck-network-layer',
    type: 'raster',
    source: 'truck-network-source',
    layout: { visibility: 'none' },
    paint: { 'raster-opacity': 0.88 },
  });
  truckLayerToggle.disabled = false;

  map.addSource('mtmd-live-events-source', {
    type: 'raster',
    tiles: [mtmdTrafficTileUrl()],
    tileSize: 256,
    attribution: '© <a href="https://www.donneesquebec.ca/recherche/dataset/travaux-routiers">Travaux routiers</a> et <a href="https://www.donneesquebec.ca/recherche/dataset/avertissement-routier">avertissements routiers · MTMD Québec</a>',
  });
  map.addLayer({
    id: 'mtmd-live-events-layer',
    type: 'raster',
    source: 'mtmd-live-events-source',
    layout: { visibility: 'none' },
    paint: { 'raster-opacity': 0.92 },
  });
  if (tomtomKey) {
    map.addSource('tomtom-flow-source', {
      type: 'raster',
      tiles: [trafficTileUrl('{z}', '{x}', '{y}')],
      tileSize: 256,
      attribution: '© <a href="https://www.tomtom.com/traffic-index/">TomTom Traffic</a>',
    });
    map.addLayer({
      id: 'tomtom-flow-layer',
      type: 'raster',
      source: 'tomtom-flow-source',
      layout: { visibility: 'none' },
      paint: { 'raster-opacity': 0.86 },
    });
    map.addSource('tomtom-incidents-source', {
      type: 'raster',
      tiles: [incidentTileUrl('{z}', '{x}', '{y}')],
      tileSize: 256,
    });
    map.addLayer({
      id: 'tomtom-incidents-layer',
      type: 'raster',
      source: 'tomtom-incidents-source',
      layout: { visibility: 'none' },
      paint: { 'raster-opacity': 0.95 },
    });
    trafficLayerToggle.querySelector('.traffic-label').textContent = tr('Trafic en direct', 'Live traffic');
  }

  map.addSource('planned-route-source', {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
    attribution: tomtomKey
      ? 'Calcul routier et trafic © <a href="https://www.tomtom.com/traffic-index/">TomTom Traffic</a>'
      : 'Calcul routier © <a href="https://valhalla.github.io/valhalla/">Valhalla</a>',
  });
  map.addLayer({
    id: 'planned-route-casing',
    type: 'line',
    source: 'planned-route-source',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#fffefa', 'line-width': 9, 'line-opacity': 0.96 },
  });
  map.addLayer({
    id: 'planned-route-line',
    type: 'line',
    source: 'planned-route-source',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#216b63', 'line-width': 5, 'line-opacity': 0.96 },
  });
  trafficLayerToggle.querySelector('.traffic-label').textContent = tomtomKey ? tr('Trafic en direct', 'Live traffic') : tr('Entraves en direct', 'Live road events');
  trafficLayerToggle.disabled = false;
});

let satelliteViewActive = false;
let roadMapCamera = null;
mapViewToggle.addEventListener('click', () => {
  if (!map.getLayer('satellite-layer')) return;
  satelliteViewActive = !satelliteViewActive;
  if (satelliteViewActive) {
    roadMapCamera = { center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing() };
    map.setLayoutProperty('osm', 'visibility', 'none');
    map.setLayoutProperty('satellite-layer', 'visibility', 'visible');
    map.setLayoutProperty('satellite-buildings-3d', 'visibility', 'visible');
    map.easeTo({ pitch: 55, bearing: map.getBearing() - 12, zoom: Math.max(map.getZoom(), 13.2), duration: 700 });
  } else {
    map.setLayoutProperty('osm', 'visibility', 'visible');
    map.setLayoutProperty('satellite-layer', 'visibility', 'none');
    map.setLayoutProperty('satellite-buildings-3d', 'visibility', 'none');
    map.easeTo({ center: roadMapCamera?.center ?? map.getCenter(), pitch: 0, bearing: roadMapCamera?.bearing ?? 0, zoom: roadMapCamera?.zoom ?? map.getZoom(), duration: 550 });
  }
  mapViewToggle.setAttribute('aria-pressed', String(satelliteViewActive));
});

truckLayerToggle.addEventListener('click', () => {
  if (!map.getLayer('truck-network-layer')) return;
  const isVisible = map.getLayoutProperty('truck-network-layer', 'visibility') === 'visible';
  map.setLayoutProperty('truck-network-layer', 'visibility', isVisible ? 'none' : 'visible');
  truckLayerToggle.setAttribute('aria-pressed', String(!isVisible));
  truckLegend.hidden = isVisible;
});

truckLegendClose.addEventListener('click', () => { truckLegend.hidden = true; });

trafficLayerToggle.addEventListener('click', () => {
  if (!map.getLayer('mtmd-live-events-layer')) return;
  const isVisible = map.getLayoutProperty('mtmd-live-events-layer', 'visibility') === 'visible';
  const willBeVisible = !isVisible;
  map.setLayoutProperty('mtmd-live-events-layer', 'visibility', willBeVisible ? 'visible' : 'none');
  if (tomtomKey && map.getLayer('tomtom-flow-layer')) {
    map.setLayoutProperty('tomtom-flow-layer', 'visibility', willBeVisible ? 'visible' : 'none');
    map.setLayoutProperty('tomtom-incidents-layer', 'visibility', willBeVisible ? 'visible' : 'none');
  }
  trafficLayerToggle.setAttribute('aria-pressed', String(willBeVisible));
  trafficLegend.hidden = !willBeVisible;
  trafficLegend.querySelector('.traffic-description').textContent = tomtomKey
    ? tr('Circulation et incidents TomTom en direct, plus travaux et avertissements officiels du MTMD.', 'Live TomTom traffic and incidents, plus official MTMD construction and warnings.')
    : tr('Travaux et avertissements officiels du MTMD. Aucune vitesse de congestion en direct configurée.', 'Official MTMD construction and warnings. Live congestion speeds are not configured.');
  if (willBeVisible) {
    map.getSource('mtmd-live-events-source').setTiles([mtmdTrafficTileUrl()]);
    if (tomtomKey) refreshTomTomTraffic();
  }
});
document.querySelector('#traffic-legend-close').addEventListener('click', () => { trafficLegend.hidden = true; });

const refreshTomTomTraffic = () => {
  if (!tomtomKey || !map.getSource('tomtom-flow-source')) return;
  const refreshedAt = Math.floor(Date.now() / 300_000);
  map.getSource('tomtom-flow-source').setTiles([trafficTileUrl('{z}', '{x}', '{y}', refreshedAt)]);
  map.getSource('tomtom-incidents-source').setTiles([incidentTileUrl('{z}', '{x}', '{y}', refreshedAt)]);
};

window.setInterval(() => {
  if (map.getLayer('mtmd-live-events-layer')
    && map.getLayoutProperty('mtmd-live-events-layer', 'visibility') === 'visible') {
    map.getSource('mtmd-live-events-source').setTiles([mtmdTrafficTileUrl()]);
    refreshTomTomTraffic();
  }
}, 600_000);

const message = document.querySelector('#message');
const locateButton = document.querySelector('#locate');
let positionMarker;
let positionMarkerElement = null;
let positionMarkerMode = null;
let destinationMarker;
let origin = null;
let destination = null;

const originLabel = document.querySelector('#route-origin');
const destinationLabel = document.querySelector('#route-destination');
const routeStateText = document.querySelector('#route-state-text');
const routeOriginPicker = document.querySelector('#route-origin-picker');
const routeDestinationPicker = document.querySelector('#route-destination-picker');
const routeConfirmButton = document.querySelector('#route-confirm');
const routeSummary = document.querySelector('#route-summary');
const routeStepsDetails = document.querySelector('#route-steps-details');
const routeStepsList = document.querySelector('#route-steps-list');
const restrictionWarning = document.querySelector('#restriction-warning');
const restrictionAcknowledge = document.querySelector('#restriction-acknowledge');
const routeSheet = document.querySelector('.route-sheet');
const routeSheetToggle = document.querySelector('#route-sheet-toggle');
const mapPanel = document.querySelector('.map-panel');
const navigationBanner = document.querySelector('#navigation-banner');
const navigationPanel = document.querySelector('#navigation-panel');
const navigationInstruction = document.querySelector('#nav-instruction');
const navigationDistance = document.querySelector('#nav-distance');
const speedometer = document.querySelector('#speedometer');
const speedValue = document.querySelector('#speed-value');
const navigationTurnIcon = document.querySelector('#nav-turn-icon');
const navigationLanes = document.querySelector('#nav-lanes');
const navigationLanesDiagram = document.querySelector('#nav-lanes-diagram');
const navigationEta = document.querySelector('#nav-eta');
const navigationRemaining = document.querySelector('#nav-remaining');
const navigationGpsQuality = document.querySelector('#nav-gps-quality');
const navigationRecalculate = document.querySelector('#nav-recalculate');
const navigationStop = document.querySelector('#nav-stop');
const languageToggle = document.querySelector('#language-toggle');
const routeModeSelect = document.querySelector('#route-mode');
const routeModeTruckButton = document.querySelector('#route-mode-truck');
const routeModeCarButton = document.querySelector('#route-mode-car');
const profilePanel = document.querySelector('#profile-panel');
const profileOpen = document.querySelector('#profile-open');
const setRouteModeControlsDisabled = (disabled) => {
  routeModeSelect.disabled = disabled;
  routeModeTruckButton.disabled = disabled;
  routeModeCarButton.disabled = disabled;
};
let routeCalculated = false;
let navigationActive = false;
let activeRoute = null;
let routeSteps = [];
let currentStepIndex = 0;
let lastProgressMeters = 0;
let lastRenderedRouteProgressMeters = 0;
let spokenStages = new Map();
let lastGpsPoint = null;
let lastGpsHeading = null;
let lastGpsTimestamp = null;
let displayedSpeedKmh = 0;
let positionAnimationFrame = null;
let renderedPositionHeading = null;
let gpsWatchId = null;
let refreshRouteTimer = null;
let screenWakeLock = null;
let rerouteInFlight = false;
let offRouteReadings = 0;
let lastRerouteAt = 0;
const emptyRoute = { type: 'FeatureCollection', features: [] };
const updateGpsQuality = (accuracy) => {
  const status = gpsAccuracyStatus(accuracy);
  if (status.quality === 'unknown') {
    navigationGpsQuality.textContent = tr('GPS indisponible', 'GPS unavailable');
    navigationGpsQuality.dataset.quality = status.quality;
    return;
  }
  navigationGpsQuality.textContent = `GPS ±${status.meters} m`;
  navigationGpsQuality.dataset.quality = status.quality;
};
const updatePositionMarker = (point, heading) => {
  if (!positionMarkerElement) {
    if (positionMarker) positionMarker.remove();
    positionMarkerElement = document.createElement('div');
    positionMarkerElement.className = 'truck-direction-marker';
    positionMarkerElement.setAttribute('aria-hidden', 'true');
    positionMarker = new Marker({ element: positionMarkerElement, anchor: 'center', rotationAlignment: 'viewport' })
      .setLngLat(point)
      .addTo(map);
  }
  if (positionMarkerMode !== routeMode) {
    positionMarkerElement.classList.toggle('is-car', routeMode === 'car');
    positionMarkerElement.innerHTML = routeMode === 'car'
      ? '<span class="truck-direction-halo"></span><svg class="truck-direction-icon" viewBox="0 0 56 72" aria-hidden="true"><path class="car-body" d="M18 17q2-7 8-8h4q6 1 8 8l5 13v29q0 5-5 5H18q-5 0-5-5V30l5-13Z"/><path class="car-window" d="m20 18 3-5q1-2 4-2h2q3 0 4 2l3 5v12H20zM19 34h18v18H19z"/><path class="car-wheels" d="M13 31h4v9h-4m26-9h4v9h-4m-30 8h5v8H9m33-8h5v8h-5"/><path class="car-front" d="m28 5-4 6h8z"/></svg>'
      : '<span class="truck-direction-halo"></span><svg class="truck-direction-icon topdown-truck-icon" viewBox="24 -24 52 100" aria-hidden="true"><g class="topdown-truck" transform="rotate(-90 50 26)"><path class="topdown-wheel" d="M31 7h5v4h-5zm38 0h5v4h-5zm15 0h5v4h-5zM31 41h5v4h-5zm38 0h5v4h-5zm15 0h5v4h-5z"/><path class="topdown-outline" d="M37 5h55q5 0 5 5v32q0 5-5 5H37V5ZM37 7H23C14 7 8 12 6 21l-2 5 2 5c2 9 8 14 17 14h14V7Z"/><path class="topdown-cargo" d="M43 7h48q3 0 3 3v32q0 3-3 3H43z"/><path class="topdown-rib" d="M51 8v36m9-36v36m9-36v36m9-36v36m9-36v36"/><path class="topdown-glass" d="M20 10q-6 3-8 11l-1 5 1 5q2 8 8 11l14-3V13z"/><path class="topdown-detail" d="M6 22l8 2m-8 6 8-2m23-17v34m-9-18h8"/><path class="topdown-lamp" d="M4 23h4v6H4zM89 9h4v3h-4zm0 31h4v3h-4z"/></g></svg>';
    positionMarkerMode = routeMode;
  }
  positionMarker.setLngLat(point);
  positionMarker.setRotation(Number.isFinite(heading) ? bearingDelta(map.getBearing(), heading) : 0);
  positionMarkerElement.classList.add('has-heading');
};
const animatePositionMarker = (point, heading) => {
  if (!positionMarkerElement) {
    updatePositionMarker(point, heading);
    renderedPositionHeading = heading;
    return;
  }
  if (positionAnimationFrame !== null) cancelAnimationFrame(positionAnimationFrame);
  const from = positionMarker.getLngLat().toArray();
  const startHeading = Number.isFinite(renderedPositionHeading) ? renderedPositionHeading : heading;
  const startedAt = performance.now();
  const duration = 850;
  const draw = (now) => {
    const progress = Math.min(1, (now - startedAt) / duration);
    const eased = progress * progress * (3 - 2 * progress);
    const current = [from[0] + (point[0] - from[0]) * eased, from[1] + (point[1] - from[1]) * eased];
    const currentHeading = startHeading + bearingDelta(startHeading, heading) * eased;
    positionMarker.setLngLat(current);
    positionMarker.setRotation(bearingDelta(map.getBearing(), currentHeading));
    renderedPositionHeading = currentHeading;
    if (progress < 1) positionAnimationFrame = requestAnimationFrame(draw);
    else positionAnimationFrame = null;
  };
  positionAnimationFrame = requestAnimationFrame(draw);
};
const setRouteSheetCollapsed = (collapsed) => {
  routeSheet.classList.toggle('is-collapsed', collapsed);
  mapPanel.classList.toggle('route-sheet-collapsed', collapsed);
  routeSheetToggle.setAttribute('aria-expanded', String(!collapsed));
  routeSheetToggle.setAttribute('aria-label', collapsed
    ? tr('Agrandir le panneau de trajet', 'Expand trip panel')
    : tr('Réduire le panneau de trajet', 'Collapse trip panel'));
};
const applyLanguage = () => {
  document.documentElement.lang = language;
  languageToggle.textContent = language === 'fr' ? 'EN' : 'FR';
  languageToggle.setAttribute('aria-label', tr('Passer en anglais', 'Switch language to French'));
  languageToggle.title = tr('Passer en anglais', 'Switch language to French');
  const set = (selector, text) => { const element = document.querySelector(selector); if (element) element.textContent = text; };
  const attr = (selector, name, value) => { const element = document.querySelector(selector); if (element) element.setAttribute(name, value); };
  attr('.map-panel', 'aria-label', tr('Carte GPS de Montréal', 'Montreal truck GPS map'));
  attr('.brand-badge', 'aria-label', tr('GPS camion Montréal', 'Montreal truck GPS'));
  attr('#profile-open', 'aria-label', tr('Modifier le type de trajet ou le profil véhicule', 'Change route type or vehicle profile'));
  attr('#profile-panel', 'aria-label', tr('Type de trajet et profil du véhicule', 'Route type and vehicle profile'));
  attr('#destination-query', 'placeholder', tr('Où va-t-on ? Adresse ou lieu', 'Where to? Address or place'));
  set('label[for="destination-query"]', tr('Rechercher une adresse ou destination', 'Search an address or destination'));
  attr('#destination-search button[type="submit"]', 'aria-label', tr('Rechercher la destination', 'Search destination'));
  set('.profile-open-label', routeMode === 'car' ? tr('VOITURE', 'CAR') : tr('ISUZU · 20 PI', 'ISUZU · 20 FT'));
  attr('#route-mode-switch', 'aria-label', tr('Choisir le type de véhicule', 'Choose vehicle type'));
  attr('#route-mode-truck', 'aria-label', tr('Choisir le trajet camion', 'Choose truck route'));
  attr('#route-mode-car', 'aria-label', tr('Choisir le trajet voiture', 'Choose car route'));
  set('#route-mode-truck span', tr('Camion', 'Truck'));
  set('#route-mode-car span', tr('Voiture', 'Car'));
  routeModeTruckButton.setAttribute('aria-pressed', String(routeMode === 'truck'));
  routeModeCarButton.setAttribute('aria-pressed', String(routeMode === 'car'));
  set('label[for="route-mode"] span', tr('Type de trajet', 'Route type'));
  routeModeSelect.options[0].textContent = tr('Camion · routes adaptées', 'Truck · truck-legal routes');
  routeModeSelect.options[1].textContent = tr('Voiture · trajet le plus rapide', 'Car · fastest route');
  routeModeSelect.value = routeMode;
  profilePanel.classList.toggle('car-mode', routeMode === 'car');
  set('#truck-layer-toggle span:nth-child(2)', tr('Restrictions camions', 'Truck restrictions'));
  attr('#truck-layer-toggle', 'aria-label', tr('Afficher les restrictions camions', 'Show truck restrictions'));
  attr('#truck-layer-toggle', 'title', tr('Restrictions camions', 'Truck restrictions'));
  set('.traffic-label', tomtomKey ? tr('Trafic en direct', 'Live traffic') : tr('Entraves en direct', 'Live road events'));
  attr('#traffic-layer-toggle', 'aria-label', tomtomKey ? tr('Afficher le trafic en direct', 'Show live traffic') : tr('Afficher les entraves en direct', 'Show live road events'));
  attr('#traffic-layer-toggle', 'title', tomtomKey ? tr('Trafic en direct', 'Live traffic') : tr('Entraves en direct', 'Live road events'));
  set('.map-view-label', tr('Vue satellite 3D', '3D satellite view'));
  attr('#map-view-toggle', 'aria-label', tr('Basculer entre la carte et la vue satellite 3D', 'Switch between road map and 3D satellite view'));
  attr('#map-view-toggle', 'title', tr('L’image satellite utilise plus de données LTE.', 'Satellite imagery uses more mobile data.'));
  attr('#locate', 'aria-label', tr('Me localiser', 'Locate me')); attr('#locate', 'title', tr('Me localiser', 'Locate me'));
  attr('#truck-legend', 'aria-label', tr('Légende du réseau officiel de camionnage', 'Official truck network legend'));
  set('#truck-legend .legend-heading strong', tr('Réseau officiel de camionnage', 'Official truck network'));
  attr('#truck-legend-close', 'aria-label', tr('Fermer la légende', 'Close legend'));
  const legendLabels = language === 'fr'
    ? [['Transit permis', 'Réseau privilégié aux véhicules lourds'], ['Restreint', 'Vérifier les limites et conditions'], ['Livraison locale', 'Pas de transit à travers ces rues']]
    : [['Truck route', 'Preferred network for heavy vehicles'], ['Restricted', 'Check limits and conditions'], ['Local delivery', 'No through truck traffic on these streets']];
  document.querySelectorAll('#truck-legend li').forEach((item, index) => {
    item.querySelector('strong').textContent = legendLabels[index][0]; item.querySelector('small').textContent = legendLabels[index][1];
  });
  set('#truck-legend > p', language === 'fr'
    ? 'Réseau officiel de camionnage du MTMD. Les routes interdites sont évitées quand le service est joignable. Respecte toujours la signalisation sur place.'
    : 'Official Quebec MTMD truck network. Prohibited roads are avoided when the service is available. Always follow posted signs.');
  attr('#traffic-legend', 'aria-label', tr('Information de circulation en direct', 'Live traffic information'));
  set('#traffic-legend .legend-heading strong', tr('Trafic et entraves en direct', 'Live traffic and road events'));
  attr('#traffic-legend-close', 'aria-label', tr('Fermer les alertes', 'Close alerts'));
  set('.traffic-description', tomtomKey
    ? tr('Circulation et incidents TomTom en direct, plus travaux et avertissements officiels du MTMD.', 'Live TomTom traffic and incidents, plus official MTMD construction and warnings.')
    : tr('Travaux et avertissements officiels du MTMD. Aucune vitesse de congestion en direct configurée.', 'Official MTMD construction and warnings. Live congestion speeds are not configured.'));
  attr('.route-sheet', 'aria-label', tr('État du trajet', 'Trip status'));
  routeSheetToggle.setAttribute('aria-label', routeSheet.classList.contains('is-collapsed')
    ? tr('Agrandir le panneau de trajet', 'Expand trip panel')
    : tr('Réduire le panneau de trajet', 'Collapse trip panel'));
  set('#route-state-text', navigationActive
    ? tr('Navigation en cours', 'Navigation in progress')
    : routeCalculated
    ? tr('Trajet prêt à confirmer', 'Route ready to confirm')
    : searchMode === 'origin'
    ? tr('Choisis un point de départ', 'Choose a starting point')
    : origin && destination
    ? tr('Départ et destination définis', 'Start and destination set')
    : tr('Prêt à préparer le trajet', 'Ready to plan your trip'));
  if (!routeCalculated && !navigationActive) {
    message.textContent = tr('Choisis une destination ou appuie sur le bouton de localisation.', 'Choose a destination or tap the location button.');
  }
  attr('#route-origin-picker', 'aria-label', tr('Choisir le point de départ', 'Choose starting point'));
  set('#route-origin-picker small', tr('DÉPART · TOUCHER POUR MODIFIER', 'START · TAP TO CHANGE'));
  if (!origin) set('#route-origin', tr('Choisir le départ', 'Choose starting point'));
  attr('#route-destination-picker', 'aria-label', tr('Choisir la destination', 'Choose destination'));
  set('#route-destination-picker small', tr('ARRIVÉE · TOUCHER POUR MODIFIER', 'DESTINATION · TAP TO CHANGE'));
  if (!destination) set('#route-destination', tr('Rechercher une destination', 'Search for a destination'));
  set('#restriction-warning > strong', tr('Restrictions officielles non confirmées', 'Official restrictions not confirmed'));
  set('#restriction-warning > p', tr('Vérifie la signalisation et les interdictions camion sur la route avant de continuer.', 'Check road signs and truck prohibitions along the route before continuing.'));
  const ackLabel = restrictionAcknowledge.parentElement;
  ackLabel.lastChild.textContent = tr(' J’ai vérifié et je veux démarrer quand même.', ' I checked and want to start anyway.');
  attr('#restriction-warning', 'aria-label', tr('Restrictions camion à vérifier', 'Truck restrictions to check'));
  attr('#navigation-banner', 'aria-label', tr('Prochaine indication', 'Next direction'));
  attr('#navigation-panel', 'aria-label', tr('Navigation en cours', 'Navigation in progress'));
  set('#nav-instruction-label', tr('PROCHAINE MANŒUVRE', 'NEXT TURN'));
  set('#nav-lanes-label', tr('Voies recommandées', 'Recommended lanes'));
  set('#route-steps-summary', tr('Voir les étapes et les voies', 'View steps and lanes'));
  attr('#nav-gps-quality', 'title', tr('Précision estimée par le GPS du téléphone, en mètres', 'Estimated accuracy from the phone GPS, in metres'));
  set('#nav-recalculate', tr('Recalculer', 'Recalculate')); set('#nav-stop', tr('Terminer', 'End trip'));
  set('.profile-panel-header small', tr('TYPE DE TRAJET', 'ROUTE TYPE'));
  set('.profile-panel-header strong', routeMode === 'car' ? tr('Voiture', 'Car') : tr('Isuzu caisse de 20 pi', 'Isuzu with 20 ft box'));
  attr('#profile-close', 'aria-label', tr('Fermer le profil', 'Close profile'));
  const formLabels = document.querySelectorAll('.field-grid label');
  const truckFields = language === 'fr'
    ? [['Longueur totale', 'pi'], ['Largeur', 'po'], ['Hauteur totale', 'pi'], ['PNBV', 'lb']]
    : [['Overall length', 'ft'], ['Width', 'in'], ['Overall height', 'ft'], ['GVWR', 'lb']];
  formLabels.forEach((label, index) => { label.childNodes[0].textContent = `${truckFields[index][0]} `; label.querySelector('span').textContent = truckFields[index][1]; });
  set('.save-button', tr('Enregistrer le camion', 'Save truck profile'));
  set('.profile-note', tr(
    'Estimation prudente pour un Isuzu avec caisse de 20 pi : 25 pi au total, 102 po de large, 13 pi de haut et PNBV de 19 500 lb. Confirme la hauteur réelle de la caisse et les données de la plaque avant de rouler.',
    'Conservative estimate for an Isuzu with a 20 ft box: 25 ft overall, 102 in wide, 13 ft high and 19,500 lb GVWR. Confirm the actual box height and door-plaque specifications before driving.',
  ));
  destinationQuery.placeholder = searchMode === 'origin'
    ? tr('Rechercher le point de départ…', 'Search for starting point…')
    : tr('Où va-t-on ? Adresse ou lieu', 'Where to? Address or place');
  updateRouteButton();
  if (activeRoute && !routeSummary.hidden) {
    const metric = routeSummary.querySelector('span');
    const caveat = routeSummary.querySelector('small');
    if (metric) metric.textContent = `${(activeRoute.distance / 1000).toFixed(1)} km · ${formatDuration(activeRoute.duration)}`;
    if (caveat) caveat.textContent = routeSummaryDescription(activeRoute);
  }
};
let sheetPointerStartY = null;
let sheetDragHandled = false;
routeSheetToggle.addEventListener('pointerdown', (event) => {
  sheetPointerStartY = event.clientY;
  sheetDragHandled = false;
});
routeSheetToggle.addEventListener('pointerup', (event) => {
  if (sheetPointerStartY === null) return;
  const deltaY = event.clientY - sheetPointerStartY;
  if (Math.abs(deltaY) > 28) {
    setRouteSheetCollapsed(deltaY > 0);
    sheetDragHandled = true;
  }
  sheetPointerStartY = null;
});
routeSheetToggle.addEventListener('pointercancel', () => { sheetPointerStartY = null; });
routeSheetToggle.addEventListener('click', () => {
  if (sheetDragHandled) {
    sheetDragHandled = false;
    return;
  }
  setRouteSheetCollapsed(!routeSheet.classList.contains('is-collapsed'));
});
languageToggle.addEventListener('click', () => {
  language = language === 'fr' ? 'en' : 'fr';
  localStorage.setItem('truck-language-v1', language);
  applyLanguage();
  if (activeRoute && routeCalculated && !navigationActive) {
    message.textContent = tr('Les indications seront préparées dans cette langue au démarrage.', 'Turn-by-turn directions will use this language when navigation starts.');
  }
  if (navigationActive && lastGpsPoint) recalculateFrom(lastGpsPoint, {
    automatic: true,
    allowUnverified: Boolean(activeRoute?.properties?.criticalNotices?.length && restrictionAcknowledge.checked),
  });
});
const updateRouteButton = () => {
  routeConfirmButton.disabled = !(origin && destination);
  routeConfirmButton.textContent = routeCalculated
    ? tr('Démarrer la navigation', 'Start navigation')
    : tr('Confirmer et calculer le trajet', 'Confirm and calculate route');
  if (!routeCalculated) mapPanel.classList.remove('route-searching');
  mapPanel.classList.toggle('route-ready-mode', routeCalculated);
  navigationBanner.hidden = !routeCalculated || mapPanel.classList.contains('route-searching');
};
const clearPlannedRoute = () => {
  if (navigationActive) stopNavigation();
  routeCalculated = false;
  activeRoute = null;
  routeSteps = [];
  renderRouteSteps();
  navigationLanes.hidden = true;
  currentStepIndex = 0;
  lastProgressMeters = 0;
  spokenStages.clear();
  routeSummary.hidden = true;
  restrictionWarning.hidden = true;
  restrictionAcknowledge.checked = false;
  navigationPanel.hidden = true;
  routeSheet.classList.remove('navigation-active');
  mapPanel.classList.remove('navigation-mode');
  const source = map.getSource('planned-route-source');
  if (source) source.setData(emptyRoute);
  updateRouteButton();
};
const placeDestinationMarker = (coordinates) => {
  if (destinationMarker) destinationMarker.remove();
  destinationMarker = new Marker({ color: '#d2754f', draggable: true }).setLngLat(coordinates).addTo(map);
  destinationMarker.on('dragend', () => {
    if (!destination) return;
    const { lng, lat } = destinationMarker.getLngLat();
    destination.coordinates = [lng, lat];
    localStorage.setItem('truck-destination-v1', JSON.stringify(destination));
    clearPlannedRoute();
    message.textContent = tr('Épingle déplacée. Vérifie le point d’accès, puis recalcule le trajet.', 'Pin moved. Check the access point, then recalculate the route.');
    routeStateText.textContent = tr('Destination ajustée', 'Destination adjusted');
  });
};
const savedOrigin = localStorage.getItem('truck-origin-v1');
if (savedOrigin) {
  try {
    origin = JSON.parse(savedOrigin);
    positionMarker = new Marker({ color: '#4c876a' }).setLngLat(origin.coordinates).addTo(map);
    originLabel.textContent = origin.label;
  } catch {
    localStorage.removeItem('truck-origin-v1');
  }
}

const destinationForm = document.querySelector('#destination-search');
const destinationQuery = document.querySelector('#destination-query');
const destinationResults = document.querySelector('#destination-results');
let searchMode = 'destination';
applyLanguage();
const setSearchMode = (mode) => {
  searchMode = mode;
  mapPanel.classList.toggle('route-searching', routeCalculated);
  navigationBanner.hidden = true;
  destinationQuery.placeholder = mode === 'origin' ? tr('Rechercher le point de départ…', 'Search for starting point…') : tr('Où va-t-on ? Adresse ou lieu', 'Where to? Address or place');
  destinationForm.querySelector('button[type="submit"]').setAttribute(
    'aria-label', mode === 'origin' ? tr('Rechercher le point de départ', 'Search for starting point') : tr('Rechercher la destination', 'Search destination'),
  );
  routeStateText.textContent = mode === 'origin' ? tr('Choisis un point de départ', 'Choose a starting point') : tr('Choisis une destination', 'Choose a destination');
  destinationResults.hidden = true;
  destinationQuery.focus({ preventScroll: true });
};
routeOriginPicker.addEventListener('click', () => setSearchMode('origin'));
routeDestinationPicker.addEventListener('click', () => setSearchMode('destination'));
const savedDestination = localStorage.getItem('truck-destination-v1');
if (savedDestination) {
  try {
    destination = JSON.parse(savedDestination);
    placeDestinationMarker(destination.coordinates);
    destinationLabel.textContent = destination.label;
    destinationQuery.value = destination.label;
  } catch {
    localStorage.removeItem('truck-destination-v1');
  }
}
updateRouteButton();

const formatDuration = (seconds) => {
  const minutes = Math.max(1, Math.round(seconds / 60));
  return minutes < 60 ? tr(`${minutes} min`, `${minutes} min`) : tr(`${Math.floor(minutes / 60)} h ${minutes % 60} min`, `${Math.floor(minutes / 60)} hr ${minutes % 60} min`);
};
const routeCapabilitiesMessage = (route, action = tr('Calcul terminé', 'Calculation complete')) => {
  if (route.properties?.vehicleMode === 'car') {
    const traffic = route.properties.liveTraffic
      ? tr('circulation TomTom en direct appliquée', 'live TomTom traffic applied')
      : tr('calcul sans trafic en direct', 'calculated without live traffic');
    return `${action} · ${traffic}. ${tr('Le trajet est calculé pour une voiture.', 'The route is calculated for a car.')}`;
  }
  const traffic = route.properties?.liveTraffic ? tr('circulation TomTom en direct appliquée', 'live TomTom traffic applied') : tr('calcul sans trafic en direct', 'calculated without live traffic');
  const official = route.properties?.officialCheck ? tr('restrictions MTMD vérifiées et appliquées', 'MTMD restrictions checked and applied') : tr('réseau officiel MTMD non vérifié', 'official MTMD network not verified');
  const warning = route.properties?.criticalNotices?.length ? ` ${tr('ATTENTION', 'WARNING')}: ${route.properties.criticalNotices[0]}` : '';
  return `${action} · ${traffic} · ${official}.${warning} ${tr('Les panneaux et règles locales restent prioritaires.', 'Posted signs and local rules always take priority.')}`;
};
const getTruckProfile = () => {
  const saved = JSON.parse(localStorage.getItem('truck-profile-v1') || '{}');
  const form = document.querySelector('#truck-profile');
  const value = (name, fallback) => Number(form.elements.namedItem(name)?.value) || saved[name] || fallback;
  return { height: value('height', 13), width: value('width', 102), length: value('length', 25), gvwr: value('gvwr', 19500) };
};
const decodePolyline6 = (encoded) => {
  let index = 0; let latitude = 0; let longitude = 0;
  const coordinates = [];
  const read = () => {
    let result = 0; let shift = 0; let byte;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    return (result & 1) ? ~(result >> 1) : (result >> 1);
  };
  while (index < encoded.length) {
    latitude += read(); longitude += read();
    coordinates.push([longitude / 1e6, latitude / 1e6]);
  }
  return coordinates;
};
const valhallaManeuverType = (type) => ({
  1: 'depart', 2: 'depart', 3: 'depart', 4: 'arrive', 5: 'arrive', 6: 'arrive',
  9: 'turn', 10: 'turn', 11: 'turn', 12: 'turn', 13: 'turn', 14: 'turn', 15: 'turn', 16: 'turn',
  17: 'on ramp', 18: 'on ramp right', 19: 'on ramp left', 20: 'off ramp right', 21: 'off ramp left',
  22: 'stay straight', 23: 'stay right', 24: 'stay left',
  25: 'merge', 26: 'roundabout', 27: 'roundabout', 37: 'merge right', 38: 'merge left',
}[type] || 'continue');
const mercator = ([lon, lat]) => {
  const safeLat = Math.max(-85, Math.min(85, lat));
  return [6_378_137 * lon * Math.PI / 180, 6_378_137 * Math.log(Math.tan(Math.PI / 4 + safeLat * Math.PI / 360))];
};
const readRestrictionFeatures = (xml, routeCoordinates) => {
  const documentXml = new DOMParser().parseFromString(xml, 'application/xml');
  if (documentXml.querySelector('parsererror')) throw new Error('format réseau camion illisible');
  if (documentXml.getElementsByTagNameNS('*', 'ExceptionReport').length) throw new Error('le service MTMD a refusé la requête');
  const members = [...documentXml.getElementsByTagNameNS('*', 'member')];
  const routePoints = routeCoordinates;
  const restrictions = [];
  for (const member of members) {
    const feature = member.firstElementChild;
    if (!feature) continue;
    const property = (name) => [...feature.getElementsByTagName('*')]
      .find((element) => element.localName.toLowerCase() === name.toLowerCase())?.textContent?.trim() || '';
    const code = property('codeclasse');
    if (!['2', '3', '6', '9'].includes(code)) continue;
    // Classe 2 comporte des limites d'essieux/longueur dont l'interprétation varie.
    // On l'évite prudemment au lieu de supposer le nombre d'essieux du camion.
    const sequences = [...feature.getElementsByTagNameNS('*', 'posList')];
    const line = sequences.flatMap((sequence) => {
      const values = sequence.textContent.trim().split(/\s+/).map(Number).filter(Number.isFinite);
      const points = [];
      for (let index = 0; index + 1 < values.length; index += 2) {
        const [x, y] = [values[index], values[index + 1]];
        const lon = x / 6_378_137 * 180 / Math.PI;
        const lat = (2 * Math.atan(Math.exp(y / 6_378_137)) - Math.PI / 2) * 180 / Math.PI;
        points.push([lon, lat]);
      }
      return points;
    });
    if (line.length < 2) continue;
    let nearest = Infinity;
    for (const point of line) nearest = Math.min(nearest, distanceFromRoute(point, routePoints));
    if (nearest < 15) restrictions.push({ code, description: property('descclasse'), coordinates: line, nearest });
  }
  return { restrictions, returned: members.length, matched: documentXml.documentElement.getAttribute('numberMatched') };
};
const getOfficialTruckRestrictions = async (routeCoordinates) => {
  // Query small route corridors instead of one large rectangle to reduce LTE transfer.
  const projected = routeCoordinates.map(mercator);
  const chunks = [];
  let chunk = [projected[0]];
  let distanceInChunk = 0;
  for (let index = 1; index < projected.length; index += 1) {
    const previous = projected[index - 1]; const current = projected[index];
    distanceInChunk += Math.hypot(current[0] - previous[0], current[1] - previous[1]);
    chunk.push(current);
    if (distanceInChunk >= 5000 || index === projected.length - 1) {
      chunks.push(chunk);
      chunk = index < projected.length - 1 ? [current] : [];
      distanceInChunk = 0;
    }
  }

  const restrictions = [];
  let complete = true;
  for (const points of chunks) {
    const margin = 75;
    const box = [
      Math.min(...points.map((point) => point[0])) - margin,
      Math.min(...points.map((point) => point[1])) - margin,
      Math.max(...points.map((point) => point[0])) + margin,
      Math.max(...points.map((point) => point[1])) + margin,
    ];
    const url = new URL('https://ws.mapserver.transports.gouv.qc.ca/swtq');
    const params = new URLSearchParams({
      service: 'WFS', version: '2.0.0', request: 'GetFeature', typeNames: 'ms:aq_camion',
      count: '5000', srsName: 'EPSG:3857', bbox: `${box.join(',')},EPSG:3857`,
    });
    let startIndex = 0; let expected = Infinity; let chunkComplete = false;
    while (startIndex < expected && startIndex < 50_000) {
      params.set('startIndex', String(startIndex));
      url.search = params;
      const response = await fetch(url, { signal: AbortSignal.timeout(25_000) });
      if (!response.ok) throw new Error('Réseau officiel MTMD indisponible');
      const page = readRestrictionFeatures(await response.text(), routeCoordinates);
      const matched = Number(page.matched);
      if (!page.returned) {
        if (Number.isFinite(matched)) { expected = matched; chunkComplete = startIndex >= expected; }
        else chunkComplete = startIndex > 0;
        break;
      }
      restrictions.push(...page.restrictions);
      if (Number.isFinite(matched)) expected = matched;
      else if (page.returned < 5000) { expected = startIndex + page.returned; chunkComplete = true; }
      startIndex += page.returned;
      if (startIndex >= expected) chunkComplete = true;
      if (page.returned < 5000 && !Number.isFinite(matched)) break;
    }
    complete &&= chunkComplete && startIndex >= expected;
  }
  const unique = new Map();
  for (const item of restrictions) {
    const first = item.coordinates[0]; const last = item.coordinates.at(-1);
    const key = `${item.code}:${first.join(',')}:${last.join(',')}`;
    unique.set(key, item);
  }
  return { restrictions: [...unique.values()], complete };
};
const pointsToAvoid = (restrictions, destinationPoint) => {
  const points = [];
  for (const item of restrictions) {
    for (let index = 0; index < item.coordinates.length - 1; index += 1) {
      const a = item.coordinates[index]; const b = item.coordinates[index + 1];
      const midpoint = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      if (item.code === '3' && distanceFromRoute(destinationPoint, [a, b]) < 60) continue;
      if (item.code === '2' || item.code === '9' || item.code === '3' || item.code === '6') {
        if (!points.some((point) => distanceMeters(point, midpoint) < 70)) points.push(midpoint);
      }
    }
  }
  return points.slice(0, 50);
};
const restrictionPolygons = (restrictions, destinationPoint) => restrictions
  .filter((item) => !(item.code === '3' && distanceFromRoute(destinationPoint, item.coordinates) < 60))
  .flatMap((item) => item.coordinates.slice(1).map((point, index) => {
    const a = mercator(item.coordinates[index]); const b = mercator(point);
    const dx = b[0] - a[0]; const dy = b[1] - a[1];
    const length = Math.hypot(dx, dy) || 1;
    const nx = -dy / length * 8; const ny = dx / length * 8;
    const ring = [[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny],
      [b[0] - nx, b[1] - ny], [a[0] - nx, a[1] - ny], [a[0] + nx, a[1] + ny]]
      .map(([x, y]) => [(x / 6_378_137) * 180 / Math.PI, (2 * Math.atan(Math.exp(y / 6_378_137)) - Math.PI / 2) * 180 / Math.PI]);
    return { type: 'Feature', properties: { classe: item.code }, geometry: { type: 'Polygon', coordinates: [ring] } };
  })).slice(0, 300);
const requestValhallaRoute = async (from, blockedFeatures = [], mode = routeMode) => {
  const profile = getTruckProfile();
  const costing = mode === 'car' ? 'auto' : 'truck';
  const request = {
    locations: [from, destination.coordinates].map(([lon, lat]) => ({ lon, lat })),
    costing, units: 'kilometers', language: language === 'fr' ? 'fr-CA' : 'en-US', turn_lanes: true, roundabout_exits: true,
    ...(mode === 'truck' ? { costing_options: { truck: {
      height: profile.height * 0.3048, width: profile.width * 0.0254,
      length: profile.length * 0.3048, weight: profile.gvwr * 0.00045359237,
      exclude_restricted: true, hgv_no_access_penalty: 43200,
    } } } : {}),
    ...(mode === 'truck' && blockedFeatures.length ? { exclude_polygons: { type: 'FeatureCollection', features: blockedFeatures } } : {}),
  };
  const response = await fetch('https://valhalla1.openstreetmap.de/route', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Client-Id': 'montreal-truck-gps-personal' },
    body: JSON.stringify(request),
  });
  if (!response.ok) throw new Error(mode === 'car' ? 'car routing service unavailable' : 'truck routing service unavailable');
  const result = await response.json();
  const trip = result.trip;
  if (trip?.status !== 0 || !trip.legs?.length) throw new Error(trip?.status_message || (mode === 'car' ? 'car route not found' : 'truck route not found'));
  let completedLegDistance = 0;
  const legs = trip.legs.map((leg) => {
    const coordinates = decodePolyline6(leg.shape);
    const cumulativeDistance = [0];
    for (let index = 1; index < coordinates.length; index += 1) {
      cumulativeDistance.push(cumulativeDistance[index - 1] + distanceMeters(coordinates[index - 1], coordinates[index]));
    }
    const steps = (leg.maneuvers || []).map((maneuver) => {
      const shapeIndex = Math.min(maneuver.begin_shape_index || 0, coordinates.length - 1);
      const point = coordinates[shapeIndex];
      return {
        routeOffsetInMeters: completedLegDistance + cumulativeDistance[shapeIndex],
        distance: (maneuver.length || 0) * 1000, duration: maneuver.time || 0,
        name: maneuver.street_names?.[0] || '',
        maneuver: {
          location: point, type: valhallaManeuverType(maneuver.type),
          instruction: maneuver.instruction || maneuver.verbal_pre_transition_instruction || 'Continuez',
          modifier: '', lanes: maneuver.lanes || [], sign: maneuver.sign || null,
        },
        verbal_transition_alert_instruction: maneuver.verbal_transition_alert_instruction || '',
        verbal_pre_transition_instruction: maneuver.verbal_pre_transition_instruction,
        verbal_multi_cue: maneuver.verbal_multi_cue === true,
      };
    });
    completedLegDistance += cumulativeDistance.at(-1) || 0;
    return {
      geometry: { type: 'LineString', coordinates },
      steps,
    };
  });
  const coordinates = legs.flatMap((leg, index) => index ? leg.geometry.coordinates.slice(1) : leg.geometry.coordinates);
  return { geometry: { type: 'LineString', coordinates }, distance: (trip.summary.length || 0) * 1000, duration: trip.summary.time || 0, legs };
};
const requestTomTomRoute = async (from, blockedFeatures = [], mode = routeMode) => {
  if (!tomtomKey) throw new Error('La clé TomTom n’est pas configurée');
  const profile = getTruckProfile();
  const locations = [from, destination.coordinates]
    .map(([lon, lat]) => `${lat},${lon}`).join(':');
  const url = new URL(`https://api.tomtom.com/routing/1/calculateRoute/${locations}/json`);
  const params = {
    key: tomtomKey, routeType: 'fastest', traffic: 'true', travelMode: mode === 'car' ? 'car' : 'truck',
    ...(mode === 'truck' ? {
      vehicleCommercial: 'true', vehicleLength: String(profile.length * 0.3048),
      vehicleWidth: String(profile.width * 0.0254), vehicleHeight: String(profile.height * 0.3048),
      vehicleWeight: String(Math.round(profile.gvwr * 0.45359237)),
    } : {}),
    instructionsType: 'text', instructionAnnouncementPoints: 'all',
    language: language === 'fr' ? 'fr-CA' : 'en-CA', computeTravelTimeFor: 'all',
  };
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  url.searchParams.append('sectionType', 'traffic');
  url.searchParams.append('sectionType', 'lanes');
  const rectangles = blockedFeatures.flatMap((feature) => {
    const points = feature.geometry?.coordinates?.[0] || [];
    if (!points.length) return [];
    const longs = points.map((point) => point[0]);
    const lats = points.map((point) => point[1]);
    return [{
      southWestCorner: { latitude: Math.min(...lats), longitude: Math.min(...longs) },
      northEastCorner: { latitude: Math.max(...lats), longitude: Math.max(...longs) },
    }];
  }).slice(0, 10);
  const postBody = {
    supportingPoints: [from, destination.coordinates].map(([longitude, latitude]) => ({ latitude, longitude })),
    ...(rectangles.length ? { avoidAreas: { rectangles } } : {}),
  };
  const response = await fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(postBody),
    signal: AbortSignal.timeout(25_000),
  });
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    throw new Error(detail.detailedError?.message || detail.error?.description || `service de calcul TomTom indisponible (HTTP ${response.status})`);
  }
  const data = await response.json();
  const sourceRoute = data.routes?.[0];
  if (!sourceRoute?.legs?.length) throw new Error(mode === 'car' ? 'TomTom n’a pas trouvé de trajet voiture' : 'TomTom n’a pas trouvé de trajet camion');
  const points = sourceRoute.legs.flatMap((leg, index) => (leg.points || []).map((point, pointIndex) =>
    index && pointIndex === 0 ? null : [point.longitude, point.latitude]).filter(Boolean));
  const instructions = sourceRoute.guidance?.instructions || [];
  const laneSections = (sourceRoute.sections || []).filter((section) => section.sectionType?.toLowerCase() === 'lanes');
  const cumulativeOffsets = [0];
  for (let index = 1; index < points.length; index += 1) {
    cumulativeOffsets.push(cumulativeOffsets[index - 1] + distanceMeters(points[index - 1], points[index]));
  }
  const steps = instructions.map((instruction, index) => {
    const previousOffset = instructions[index - 1]?.routeOffsetInMeters || 0;
    const previousTime = instructions[index - 1]?.travelTimeInSeconds || 0;
    const point = instruction.point || points[instruction.pointIndex] || points[0];
    const instructionOffset = Number(instruction.routeOffsetInMeters) || 0;
    const laneSection = laneSections
      .map((section) => ({
        section,
        offset: cumulativeOffsets[Math.min(Number(section.endPointIndex) || 0, cumulativeOffsets.length - 1)] || 0,
      }))
      .filter(({ offset }) => instructionOffset >= offset - 25 && instructionOffset - offset <= 200)
      .sort((a, b) => Math.abs(instructionOffset - a.offset) - Math.abs(instructionOffset - b.offset))[0]?.section;
    return {
      routeOffsetInMeters: instruction.routeOffsetInMeters,
      distance: Math.max(0, (instruction.routeOffsetInMeters || 0) - previousOffset),
      duration: Math.max(0, (instruction.travelTimeInSeconds || 0) - previousTime),
      name: instruction.street || '',
      maneuver: {
        location: [point.longitude, point.latitude],
        type: instruction.instructionType === 'ARRIVE' ? 'arrive' : 'turn',
        instruction: instruction.message || tr('Continuez', 'Continue'),
        code: instruction.maneuver || '',
        lanes: laneSection?.lanes?.map((lane) => ({ directions: lane.directions || [], follow: lane.follow || '' })) || [],
      },
    };
  });
  const summary = sourceRoute.summary;
  const legs = sourceRoute.legs.map((leg) => ({
    geometry: { type: 'LineString', coordinates: leg.points.map((point) => [point.longitude, point.latitude]) },
    steps,
  }));
  return {
    geometry: { type: 'LineString', coordinates: points },
    distance: summary.lengthInMeters,
    duration: summary.travelTimeInSeconds,
    legs,
    properties: { liveTraffic: true, trafficDelayInSeconds: summary.trafficDelayInSeconds || 0 },
  };
};
const getRoute = async (from, { forNavigation = false } = {}) => {
  const mode = routeMode;
  const routeProvider = (point, blockedFeatures = []) => tomtomKey
    ? requestTomTomRoute(point, blockedFeatures, mode)
    : requestValhallaRoute(point, blockedFeatures, mode);
  let route = await routeProvider(from);
  let restrictions = [];
  let officialCheck = false;
  let unresolvedOfficial = false;
  if (mode === 'truck') {
    try {
      for (let pass = 0; pass < 3; pass += 1) {
        const result = await getOfficialTruckRestrictions(route.geometry.coordinates);
        restrictions = result.restrictions;
        officialCheck = result.complete;
        if (!officialCheck) break;
        const polygons = restrictionPolygons(restrictions, destination.coordinates);
        if (!polygons.length) break;
        if (pass === 2) { unresolvedOfficial = true; break; }
        route = await routeProvider(from, polygons);
      }
    } catch (error) {
      officialCheck = false;
      console.warn('MTMD truck restrictions could not be applied:', error);
    }
  }
  if (!route.geometry.coordinates.length) throw new Error(mode === 'car' ? 'car route has no geometry' : 'truck route has no geometry');
  route.properties = {
    vehicleMode: mode, officialCheck: mode === 'truck' ? officialCheck : null,
    liveTraffic: Boolean(route.properties?.liveTraffic), provider: tomtomKey ? 'tomtom' : 'valhalla',
    criticalNotices: mode === 'truck' && (unresolvedOfficial || !officialCheck)
      ? [tr('Impossible de confirmer les restrictions officielles du MTMD pour tout ce trajet.', 'Unable to confirm all official MTMD truck restrictions for this route.')] : [],
  };
  return { route, provider: route.properties.provider, forNavigation };
};
const renderRoute = (route, { fit = true } = {}) => {
  const coordinates = route.geometry.coordinates;
  const levels = route.legs?.[0]?.annotation?.congestion_numeric;
  const features = route.trafficFeatures?.length ? route.trafficFeatures
    : Array.isArray(levels) && levels.length
    ? levels.flatMap((congestion, index) => coordinates[index + 1]
      ? [{ type: 'Feature', properties: { congestion: Number(congestion) }, geometry: { type: 'LineString', coordinates: [coordinates[index], coordinates[index + 1]] } }]
      : [])
    : [{ type: 'Feature', properties: {}, geometry: route.geometry }];
  map.getSource('planned-route-source').setData({ type: 'FeatureCollection', features });
  lastRenderedRouteProgressMeters = 0;
  if (fit) {
    const bounds = coordinates.reduce((area, point) => area.extend(point), new LngLatBounds(coordinates[0], coordinates[0]));
    map.fitBounds(bounds, { padding: { top: 175, right: 32, bottom: 275, left: 32 }, maxZoom: 15, duration: 850 });
  }
};
const routeStepsFor = (route) => (route.legs || []).flatMap((leg) => leg.steps || []);
const maneuverSignText = (sign) => {
  if (!sign) return '';
  const texts = (items) => (items || []).map((item) => typeof item === 'string' ? item : item?.text).filter(Boolean);
  const exits = texts(sign.exit_number_elements).slice(0, 2);
  const branches = texts(sign.exit_branch_elements).slice(0, 2);
  const toward = texts(sign.exit_toward_elements).slice(0, 2);
  return [
    ...exits.map((exit) => tr(`sortie ${exit}`, `exit ${exit}`)),
    ...branches,
    ...toward.map((place) => tr(`direction ${place}`, `toward ${place}`)),
  ].join(' · ');
};
const routeStepText = (step) => {
  const banners = step.bannerInstructions || step.banner_instructions || [];
  if (banners[0]?.primary?.text) return banners[0].primary.text;
  const instruction = step.maneuver?.instruction;
  if (instruction) {
    const signText = maneuverSignText(step.maneuver.sign);
    const additionalSigns = signText && !instruction.toLocaleLowerCase().includes(signText.toLocaleLowerCase()) ? signText : '';
    return [instruction, additionalSigns].filter(Boolean).join(' · ');
  }
  const maneuver = step.maneuver || {};
  const typeText = (language === 'en' ? {
    depart: 'Continue', turn: 'Turn', merge: 'Merge', 'merge left': 'Merge left', 'merge right': 'Merge right', fork: 'Take the fork',
    'on ramp': 'Take the ramp', 'on ramp left': 'Take the ramp on the left', 'on ramp right': 'Take the ramp on the right',
    'off ramp': 'Take the exit', 'off ramp left': 'Take the exit on the left', 'off ramp right': 'Take the exit on the right',
    'stay straight': 'Stay straight', 'stay left': 'Stay left', 'stay right': 'Stay right', roundabout: 'At the roundabout',
    arrive: 'You have arrived', continue: 'Continue',
  } : {
    depart: 'Continuez', turn: 'Tournez', merge: 'Rejoignez', 'merge left': 'Rejoignez à gauche', 'merge right': 'Rejoignez à droite', fork: 'Prenez la bifurcation',
    'on ramp': 'Prenez la bretelle', 'on ramp left': 'Prenez la bretelle à gauche', 'on ramp right': 'Prenez la bretelle à droite',
    'off ramp': 'Prenez la sortie', 'off ramp left': 'Prenez la sortie à gauche', 'off ramp right': 'Prenez la sortie à droite',
    'stay straight': 'Restez tout droit', 'stay left': 'Restez à gauche', 'stay right': 'Restez à droite', roundabout: 'Au rond-point',
    arrive: 'Vous êtes arrivé', continue: 'Continuez',
  })[maneuver.type] || tr('Continuez', 'Continue');
  const modifierText = (language === 'en' ? {
    left: 'left', right: 'right', straight: 'straight',
    'slight left': 'slightly left', 'slight right': 'slightly right',
    'sharp left': 'sharp left', 'sharp right': 'sharp right',
  } : {
    left: 'à gauche', right: 'à droite', straight: 'tout droit',
    'slight left': 'légèrement à gauche', 'slight right': 'légèrement à droite',
    'sharp left': 'fortement à gauche', 'sharp right': 'fortement à droite',
  })[maneuver.modifier] || '';
  return [typeText, modifierText].filter(Boolean).join(' ') + (step.name ? tr(` sur ${step.name}`, ` onto ${step.name}`) : '');
};
const laneDirectionSymbols = [
  [4, '↶'], [8, '←'], [16, '↖'], [2, '↑'], [32, '↗'], [64, '→'],
  [128, '↷'], [256, '↶'], [512, '←'], [1024, '→'],
];
const namedLaneSymbols = {
  STRAIGHT: '↑', SLIGHT_RIGHT: '↗', RIGHT: '→', SHARP_RIGHT: '→', RIGHT_U_TURN: '↷',
  SLIGHT_LEFT: '↖', LEFT: '←', SHARP_LEFT: '←', LEFT_U_TURN: '↶',
};
const lanePreferredField = (lanes) => lanes.some((lane) => lane.follow)
  ? 'follow'
  : lanes.some((lane) => Number(lane.active) > 0) ? 'active' : 'valid';
const laneIsRecommended = (lane, field) => field === 'follow' ? Boolean(lane.follow) : Number(lane[field]) > 0;
const laneSymbolsFor = (lane, field) => Array.isArray(lane.directions)
  ? lane.directions.map((direction) => namedLaneSymbols[direction]).filter(Boolean)
  : laneDirectionSymbols.filter(([mask]) => ((Number(lane.directions) || Number(lane[field]) || 1) & mask) !== 0)
    .map(([, symbol]) => symbol);
const renderLaneGuidance = (step) => {
  const lanes = step?.maneuver?.lanes;
  if (!Array.isArray(lanes) || !lanes.length) {
    navigationLanes.hidden = true;
    navigationLanesDiagram.replaceChildren();
    return;
  }
  const preferredField = lanePreferredField(lanes);
  if (!lanes.some((lane) => laneIsRecommended(lane, preferredField))) {
    navigationLanes.hidden = true;
    navigationLanesDiagram.replaceChildren();
    return;
  }
  const fragment = document.createDocumentFragment();
  const accessibleLanes = [];
  lanes.forEach((lane, index) => {
    const recommended = laneIsRecommended(lane, preferredField);
    const laneElement = document.createElement('span');
    laneElement.className = `lane-guidance-lane${recommended ? ' is-recommended' : ''}`;
    const symbols = laneSymbolsFor(lane, preferredField);
    laneElement.textContent = symbols.join(' ') || '·';
    const spokenLane = tr(`voie ${index + 1}`, `lane ${index + 1}`);
    laneElement.setAttribute('aria-label', recommended
      ? tr(`${spokenLane}, recommandée`, `${spokenLane}, recommended`)
      : tr(spokenLane, spokenLane));
    laneElement.title = laneElement.getAttribute('aria-label');
    if (recommended) accessibleLanes.push(spokenLane);
    fragment.append(laneElement);
  });
  navigationLanesDiagram.replaceChildren(fragment);
  navigationLanesDiagram.setAttribute('aria-label', tr(
    `Voies de gauche à droite. Prends ${accessibleLanes.join(' ou ')}.`,
    `Lanes from left to right. Use ${accessibleLanes.join(' or ')}.`,
  ));
  navigationLanes.hidden = false;
};
const renderRouteSteps = () => {
  routeStepsList.replaceChildren();
  if (!routeSteps.length) {
    routeStepsDetails.hidden = true;
    return;
  }
  routeSteps.forEach((step) => {
    const item = document.createElement('li');
    const distance = Number.isFinite(step.routeOffsetInMeters) ? formatRouteDistance(step.routeOffsetInMeters) : '';
    item.textContent = [distance, routeStepText(step)].filter(Boolean).join(' · ');
    const lanes = step.maneuver?.lanes || [];
    const preferredField = lanePreferredField(lanes);
    const recommendedLanes = lanes.flatMap((lane, index) => laneIsRecommended(lane, preferredField) ? [index + 1] : []);
    if (recommendedLanes.length) {
      const laneHint = document.createElement('small');
      laneHint.className = 'route-steps-lanes';
      laneHint.textContent = tr(
        `Voie${recommendedLanes.length > 1 ? 's' : ''} ${recommendedLanes.join(' ou ')} à privilégier`,
        `Prefer lane${recommendedLanes.length > 1 ? 's' : ''} ${recommendedLanes.join(' or ')}`,
      );
      item.append(laneHint);
    }
    routeStepsList.append(item);
  });
  routeStepsDetails.hidden = false;
};
const distanceMeters = (a, b) => {
  const rad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * rad;
  const dLon = (b[0] - a[0]) * rad;
  const lat1 = a[1] * rad;
  const lat2 = b[1] * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
};
const bearingBetween = (from, to) => {
  const rad = Math.PI / 180;
  const lat1 = from[1] * rad;
  const lat2 = to[1] * rad;
  const deltaLon = (to[0] - from[0]) * rad;
  const y = Math.sin(deltaLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(deltaLon);
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
};
const bearingDelta = (from, to) => ((to - from + 540) % 360) - 180;
map.on('rotate', () => {
  if (positionMarker && Number.isFinite(lastGpsHeading)) {
    positionMarker.setRotation(bearingDelta(map.getBearing(), lastGpsHeading));
  }
});
const bearingAlongRoute = (point) => {
  const coordinates = activeRoute?.geometry?.coordinates;
  if (!Array.isArray(coordinates) || coordinates.length < 2) return null;
  let nearestIndex = 0;
  let nearestDistance = Infinity;
  coordinates.forEach((coordinate, index) => {
    const distance = distanceMeters(point, coordinate);
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearestIndex = index;
    }
  });
  return nearestIndex === coordinates.length - 1
    ? bearingBetween(coordinates[nearestIndex - 1], coordinates[nearestIndex])
    : bearingBetween(coordinates[nearestIndex], coordinates[nearestIndex + 1]);
};
const formatRouteDistance = (meters) => meters >= 1000
  ? `${new Intl.NumberFormat(language === 'fr' ? 'fr-CA' : 'en-CA', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(meters / 1000)} km`
  : `${Math.max(0, Math.round(meters / 10) * 10)} m`;
const routeProgressMeters = (point, coordinates, minimumProgress = 0, maxSnapDistance = 100) => {
  let travelled = 0;
  let nearest = Infinity;
  let nearestProgress = 0;
  const scaleX = 111_320 * Math.cos(point[1] * Math.PI / 180);
  const pointX = point[0] * scaleX;
  const pointY = point[1] * 111_320;
  for (let index = 0; index < coordinates.length - 1; index += 1) {
    const a = coordinates[index];
    const b = coordinates[index + 1];
    const length = distanceMeters(a, b);
    const ax = a[0] * scaleX; const ay = a[1] * 111_320;
    const bx = b[0] * scaleX; const by = b[1] * 111_320;
    const dx = bx - ax; const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((pointX - ax) * dx + (pointY - ay) * dy) / (dx * dx + dy * dy || 1)));
    const projected = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const progress = travelled + length * t;
    const snapDistance = distanceMeters(point, projected);
    if (progress >= minimumProgress && snapDistance < nearest) {
      nearest = snapDistance;
      nearestProgress = progress;
    }
    travelled += length;
  }
  return nearest <= maxSnapDistance ? nearestProgress : null;
};
const routeGeometryLength = (coordinates) => coordinates.slice(1).reduce(
  (total, coordinate, index) => total + distanceMeters(coordinates[index], coordinate), 0,
);
const remainingRouteCoordinates = (coordinates, progressMeters) => {
  let travelled = 0;
  for (let index = 0; index < coordinates.length - 1; index += 1) {
    const a = coordinates[index];
    const b = coordinates[index + 1];
    const segmentLength = distanceMeters(a, b);
    if (travelled + segmentLength >= progressMeters) {
      const ratio = segmentLength === 0 ? 1 : Math.max(0, Math.min(1, (progressMeters - travelled) / segmentLength));
      const start = [a[0] + (b[0] - a[0]) * ratio, a[1] + (b[1] - a[1]) * ratio];
      const following = ratio >= 1 ? coordinates.slice(index + 2) : coordinates.slice(index + 1);
      return [start, ...following];
    }
    travelled += segmentLength;
  }
  return [coordinates[coordinates.length - 1]];
};
const updateRemainingRoute = () => {
  if (!navigationActive || !activeRoute?.geometry?.coordinates?.length) return;
  const source = map.getSource('planned-route-source');
  if (!source) return;
  const fullRoute = activeRoute.geometry.coordinates;
  if (lastProgressMeters - lastRenderedRouteProgressMeters < 12
      && routeGeometryLength(fullRoute) - lastProgressMeters > 12) return;
  const remaining = remainingRouteCoordinates(fullRoute, lastProgressMeters);
  // Keep the route visible if GPS noise briefly snaps progress to the endpoint.
  const coordinates = remaining.length >= 2 ? remaining : fullRoute;
  source.setData({
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates } }],
  });
  lastRenderedRouteProgressMeters = lastProgressMeters;
};
const distanceFromRoute = (point, coordinates) => {
  const scaleX = 111_320 * Math.cos(point[1] * Math.PI / 180);
  const px = point[0] * scaleX;
  const py = point[1] * 111_320;
  let nearest = Infinity;
  for (let index = 0; index < coordinates.length - 1; index += 1) {
    const [lon1, lat1] = coordinates[index];
    const [lon2, lat2] = coordinates[index + 1];
    const x1 = lon1 * scaleX; const y1 = lat1 * 111_320;
    const x2 = lon2 * scaleX; const y2 = lat2 * 111_320;
    const dx = x2 - x1; const dy = y2 - y1;
    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy || 1)));
    nearest = Math.min(nearest, Math.hypot(px - (x1 + dx * t), py - (y1 + dy * t)));
  }
  return nearest;
};
const speakInstruction = (step, prefix = '', { early = false } = {}) => {
  if (!window.speechSynthesis) return;
  const verbalInstruction = early
    ? step.verbal_transition_alert_instruction || routeStepText(step)
    : step.verbal_pre_transition_instruction || routeStepText(step);
  const laneCue = step.maneuver?.lanes?.some((lane) => lane.follow || Number(lane.active) > 0 || Number(lane.valid) > 0)
    ? tr('Place-toi dans une des voies en vert affichées.', 'Move into one of the highlighted lanes.')
    : '';
  const speech = new SpeechSynthesisUtterance([prefix, verbalInstruction, laneCue].filter(Boolean).join(', '));
  speech.lang = language === 'fr' ? 'fr-CA' : 'en-CA';
  speech.rate = 0.94;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(speech);
};
const turnSymbolFor = (step) => {
  const code = step.maneuver?.code || '';
  if (code.includes('ARRIVE')) return '✓';
  if (code.includes('UTURN') || code.includes('U_TURN')) return code.includes('RIGHT') ? '↷' : '↶';
  if (code.includes('ROUNDABOUT')) return '↻';
  if (code.includes('LEFT')) return '←';
  if (code.includes('RIGHT')) return '→';
  if (code.includes('EXIT') || code.includes('RAMP')) return '↗';
  const type = step.maneuver?.type || '';
  if (type === 'arrive') return '✓';
  if (type.includes('left')) return '←';
  if (type.includes('right')) return '→';
  if (type === 'roundabout') return '↻';
  if (type === 'turn') return '→';
  return '↑';
};
const updateNavigationStep = (point, { speak = true, accuracy = 50, maxProgressAdvance = Infinity } = {}) => {
  if (!routeSteps.length) return;
  const coordinates = activeRoute?.geometry?.coordinates || [];
  if (coordinates.length > 1) {
    const progress = routeProgressMeters(
      point, coordinates, Math.max(0, lastProgressMeters - 60), Math.max(45, Math.min(120, accuracy * 1.5)),
    );
    if (Number.isFinite(progress) && progress <= lastProgressMeters + maxProgressAdvance) {
      lastProgressMeters = Math.max(lastProgressMeters, progress);
    }
  }
  while (currentStepIndex < routeSteps.length - 1) {
    const candidate = routeSteps[currentStepIndex + 1];
    if (!Number.isFinite(candidate.routeOffsetInMeters) || candidate.routeOffsetInMeters > lastProgressMeters + 20) break;
    currentStepIndex += 1;
  }
  const nextIndex = Math.min(currentStepIndex + 1, routeSteps.length - 1);
  const nextStep = routeSteps[nextIndex];
  renderLaneGuidance(nextStep);
  const location = nextStep?.maneuver?.location;
  const distance = Number.isFinite(nextStep?.routeOffsetInMeters)
    ? Math.max(0, nextStep.routeOffsetInMeters - lastProgressMeters)
    : location ? distanceMeters(point, location) : null;
  navigationInstruction.textContent = routeStepText(nextStep);
  navigationDistance.textContent = distance === null ? '' : tr(`Dans ${formatRouteDistance(distance)}`, `In ${formatRouteDistance(distance)}`);
  navigationTurnIcon.textContent = turnSymbolFor(nextStep);
  if (distance !== null) {
    const previousStage = spokenStages.get(nextIndex) || 0;
    const maneuverType = nextStep?.maneuver?.type;
    const needsEarlyNotice = ['on ramp', 'off ramp', 'fork', 'merge'].some((type) => maneuverType?.includes(type))
      || Boolean(maneuverSignText(nextStep?.maneuver?.sign));
    const earlyNoticeDistance = needsEarlyNotice ? 3000 : 1500;
    const stage = distance <= 65 ? 3 : distance <= 300 ? 2 : distance <= earlyNoticeDistance ? 1 : 0;
    if (speak && stage > previousStage) {
      const prefix = stage === 3 ? tr('Maintenant', 'Now') : tr(`Dans ${formatRouteDistance(distance)}`, `In ${formatRouteDistance(distance)}`);
      speakInstruction(nextStep, prefix, { early: stage === 1 });
      spokenStages.set(nextIndex, stage);
    }
  }
  if (activeRoute?.distance) {
    const remainingDistance = Math.max(0, activeRoute.distance - lastProgressMeters);
    navigationRemaining.textContent = tr(`${formatRouteDistance(remainingDistance)} restantes`, `${formatRouteDistance(remainingDistance)} remaining`);
    navigationEta.textContent = tr(`Environ ${formatDuration(activeRoute.duration * remainingDistance / activeRoute.distance)} restantes`, `About ${formatDuration(activeRoute.duration * remainingDistance / activeRoute.distance)} left`);
  }
};
const recalculateFrom = async (point, { fit = false, automatic = false, allowUnverified = false } = {}) => {
  if (rerouteInFlight || !destination) return false;
  rerouteInFlight = true;
  const vehicle = routeMode === 'car' ? tr('voiture', 'car') : tr('camion', 'truck');
  message.textContent = automatic
    ? tr(`Écart détecté : recalcul du trajet ${vehicle}…`, `Off route: recalculating ${vehicle} route…`)
    : tr(`Recalcul du trajet ${vehicle}…`, `Recalculating ${vehicle} route…`);
  routeStateText.textContent = tr('Recalcul en cours', 'Recalculating');
  try {
    const { route } = await getRoute(point, { forNavigation: true });
    if (route.properties?.criticalNotices?.length && !allowUnverified) {
      message.textContent = navigationActive
        ? `${route.properties.criticalNotices[0]} ${tr('Le nouveau trajet camion n’est pas confirmé; je garde la navigation actuelle. Vérifie la signalisation.', 'The new truck route is unverified; current navigation is being kept. Check posted signs.')}`
        : `${route.properties.criticalNotices[0]} ${tr('Je ne peux pas confirmer ce nouvel itinéraire camion.', 'I cannot confirm this new truck route.')}`;
      routeStateText.textContent = navigationActive ? tr('Navigation maintenue', 'Navigation continuing') : tr('Route non vérifiée', 'Route not verified');
      lastRerouteAt = Date.now();
      return false;
    }
    restrictionWarning.hidden = !route.properties?.criticalNotices?.length;
    activeRoute = route;
    routeSteps = routeStepsFor(route);
    renderRouteSteps();
    currentStepIndex = Math.max(0, routeSteps.findIndex((step) => step.maneuver?.type === 'depart'));
    lastProgressMeters = 0;
    lastRenderedRouteProgressMeters = 0;
    spokenStages.clear();
    routeCalculated = true;
    renderRoute(route, { fit });
    navigationEta.textContent = tr(`Environ ${formatDuration(route.duration)}`, `About ${formatDuration(route.duration)}`);
    navigationRemaining.textContent = `${(route.distance / 1000).toFixed(1)} km`;
    updateNavigationStep(point);
    updateRemainingRoute();
    message.textContent = routeCapabilitiesMessage(route, automatic ? tr('Itinéraire recalculé depuis ta position', 'Route recalculated from your location') : tr('Itinéraire actualisé', 'Route updated'));
    routeStateText.textContent = navigationActive ? tr('Navigation · route actualisée', 'Navigation · route updated') : tr('Trajet prêt à confirmer', 'Route ready to confirm');
    lastRerouteAt = Date.now();
    offRouteReadings = 0;
    return true;
  } catch {
    message.textContent = tr('Impossible de recalculer. Reste sur la route affichée et vérifie la signalisation.', 'Unable to recalculate. Follow the displayed route and check road signs.');
    routeStateText.textContent = tr('Recalcul indisponible', 'Recalculation unavailable');
    lastRerouteAt = Date.now();
    return false;
  } finally {
    rerouteInFlight = false;
  }
};
const handleNavigationPosition = (position, { forceCamera = false } = {}) => {
  const point = [position.coords.longitude, position.coords.latitude];
  const accuracy = Number.isFinite(position.coords.accuracy) ? position.coords.accuracy : 50;
  updateGpsQuality(position.coords.accuracy);
  const previousPoint = lastGpsPoint;
  const gpsMovement = previousPoint ? distanceMeters(previousPoint, point) : 0;
  const timestamp = position.timestamp || Date.now();
  const elapsedSeconds = lastGpsTimestamp ? (timestamp - lastGpsTimestamp) / 1000 : 0;
  const measuredSpeed = Number.isFinite(position.coords.speed) && position.coords.speed >= 0
    ? position.coords.speed
    : elapsedSeconds > 0 ? gpsMovement / elapsedSeconds : 0;
  const nextSpeedKmh = measuredSpeed * 3.6;
  displayedSpeedKmh = lastGpsTimestamp ? displayedSpeedKmh * 0.65 + nextSpeedKmh * 0.35 : nextSpeedKmh;
  lastGpsTimestamp = timestamp;
  speedValue.textContent = String(Math.round(displayedSpeedKmh));
  speedometer.setAttribute('aria-label', tr(`Vitesse actuelle : ${Math.round(displayedSpeedKmh)} km/h`, `Current speed: ${Math.round(displayedSpeedKmh)} km/h`));
  lastGpsPoint = point;
  let heading = Number.isFinite(position.coords.heading) && position.coords.heading >= 0 ? position.coords.heading : null;
  if (heading === null && previousPoint && position.coords.accuracy <= 40 && distanceMeters(previousPoint, point) > 5) {
    heading = bearingBetween(previousPoint, point);
  }
  if (heading === null) heading = bearingAlongRoute(point);
  if (Number.isFinite(heading)) lastGpsHeading = heading;
  origin = { label: tr('Ma position actuelle', 'My current location'), coordinates: point };
  originLabel.textContent = origin.label;
  animatePositionMarker(point, lastGpsHeading ?? 0);
  const cameraBearing = Number.isFinite(lastGpsHeading)
    ? map.getBearing() + bearingDelta(map.getBearing(), lastGpsHeading)
    : map.getBearing();
  const needsCentering = navigationFollow && (forceCamera || distanceMeters(map.getCenter().toArray(), point) > 5);
  const needsRotation = Number.isFinite(lastGpsHeading) && Math.abs(bearingDelta(map.getBearing(), lastGpsHeading)) > 3;
  if ((needsCentering || (navigationFollow && needsRotation)) && navigationActive) {
    map.easeTo({ center: point, zoom: navigationZoom, bearing: cameraBearing, duration: forceCamera ? 900 : 850 });
  } else if ((needsCentering || needsRotation) && !navigationActive) {
    map.easeTo({ center: point, zoom: Math.max(map.getZoom(), 16.2), bearing: cameraBearing, duration: forceCamera ? 900 : 850 });
  }
  updateNavigationStep(point, {
    accuracy,
    maxProgressAdvance: Math.max(300, gpsMovement * 3 + accuracy * 2),
  });
  updateRemainingRoute();
  if (accuracy <= 60 && activeRoute?.geometry?.coordinates) {
    const deviation = distanceFromRoute(point, activeRoute.geometry.coordinates);
    const offRouteThreshold = Math.max(40, accuracy * 1.5);
    offRouteReadings = deviation > offRouteThreshold ? offRouteReadings + 1 : 0;
    const requiredReadings = accuracy <= 40 ? 1 : 2;
    if (offRouteReadings >= requiredReadings && Date.now() - lastRerouteAt >= 5_000) {
      recalculateFrom(point, { automatic: true });
    }
  }
};
const stopNavigation = () => {
  if (gpsWatchId !== null) navigator.geolocation.clearWatch(gpsWatchId);
  gpsWatchId = null;
  if (refreshRouteTimer) window.clearInterval(refreshRouteTimer);
  refreshRouteTimer = null;
  if (screenWakeLock) screenWakeLock.release().catch(() => {});
  screenWakeLock = null;
  if (window.speechSynthesis) window.speechSynthesis.cancel();
  navigationActive = false;
  navigationFollow = true;
  displayedSpeedKmh = 0;
  speedValue.textContent = '0';
  speedometer.hidden = true;
  lastGpsTimestamp = null;
  destinationMarker?.setDraggable(true);
  setRouteModeControlsDisabled(false);
  if (activeRoute && routeCalculated) renderRoute(activeRoute, { fit: false });
  map.easeTo({ bearing: 0, duration: 450 });
  locateButton.disabled = false;
  locateButton.setAttribute('aria-label', tr('Me localiser', 'Locate me'));
  locateButton.title = tr('Me localiser', 'Locate me');
  navigationBanner.hidden = true;
  navigationPanel.hidden = true;
  routeSheet.classList.remove('navigation-active');
  mapPanel.classList.remove('navigation-mode');
  routeStateText.textContent = tr('Trajet arrêté', 'Trip stopped');
  message.textContent = tr('Le suivi GPS est arrêté.', 'GPS tracking is stopped.');
  updateRouteButton();
};
const startNavigation = () => {
  if (activeRoute?.properties?.criticalNotices?.length && !restrictionAcknowledge.checked) {
    restrictionWarning.hidden = false;
    message.textContent = tr('Vérifie les restrictions camion indiquées et confirme la case d’avertissement pour démarrer.', 'Check the listed truck restrictions and confirm the warning checkbox to start.');
    return;
  }
  if (!navigator.geolocation) {
    message.textContent = tr('La localisation GPS n’est pas disponible dans ce navigateur.', 'GPS location is not available in this browser.');
    return;
  }
  setRouteModeControlsDisabled(true);
  lastGpsPoint = null;
  lastGpsHeading = null;
  lastGpsTimestamp = null;
  displayedSpeedKmh = 0;
  speedValue.textContent = '0';
  routeConfirmButton.disabled = true;
  routeConfirmButton.textContent = tr('Obtention de la position GPS…', 'Getting GPS location…');
  navigator.geolocation.getCurrentPosition(async (position) => {
    const point = [position.coords.longitude, position.coords.latitude];
    const ready = await recalculateFrom(point, { fit: true, allowUnverified: restrictionAcknowledge.checked });
    if (!ready) {
      setRouteModeControlsDisabled(false);
      updateRouteButton();
      return;
    }
    navigationActive = true;
    speedometer.hidden = false;
    navigationFollow = true;
    navigationZoom = map.getMaxZoom();
    destinationMarker?.setDraggable(false);
    setRouteModeControlsDisabled(true);
    navigationBanner.hidden = false;
    navigationPanel.hidden = false;
    routeSheet.classList.add('navigation-active');
    mapPanel.classList.add('navigation-mode');
    locateButton.disabled = false;
    locateButton.setAttribute('aria-label', tr('Recentrer la carte', 'Recenter map'));
    locateButton.title = tr('Recentrer et reprendre le suivi', 'Recenter and resume following');
    routeStateText.textContent = tr('Navigation en cours', 'Navigation started');
    message.textContent = activeRoute?.properties?.criticalNotices?.length
      ? tr('Navigation active, mais le MTMD n’a pas confirmé toutes les restrictions. Suis les panneaux et interdictions camion.', 'Navigation is active, but MTMD has not confirmed all restrictions. Follow posted signs and truck prohibitions.')
      : tomtomKey
      ? tr('Position GNSS active. Le trafic TomTom est intégré et le trajet réévalué chaque minute.', 'GNSS location active. TomTom traffic is included and the route is refreshed every minute.')
      : tr('Position GNSS du téléphone active. Garde l’écran ouvert; les bouchons ne sont pas mesurés.', 'Phone GNSS location is active. Keep the screen open; traffic congestion is not measured.');
  if (map.getLayer('truck-network-layer') && routeMode === 'truck') {
      map.setLayoutProperty('truck-network-layer', 'visibility', 'visible');
      truckLayerToggle.setAttribute('aria-pressed', 'true');
    }
    if (map.getLayer('mtmd-live-events-layer')) {
      map.setLayoutProperty('mtmd-live-events-layer', 'visibility', 'visible');
      trafficLayerToggle.setAttribute('aria-pressed', 'true');
      map.getSource('mtmd-live-events-source').setTiles([mtmdTrafficTileUrl()]);
    }
    if (tomtomKey && map.getLayer('tomtom-flow-layer')) {
      map.setLayoutProperty('tomtom-flow-layer', 'visibility', 'visible');
      map.setLayoutProperty('tomtom-incidents-layer', 'visibility', 'visible');
      refreshTomTomTraffic();
      trafficLegend.hidden = false;
      trafficLayerToggle.setAttribute('aria-pressed', 'true');
    }
    if (refreshRouteTimer) window.clearInterval(refreshRouteTimer);
    refreshRouteTimer = window.setInterval(() => {
      if (navigationActive && lastGpsPoint && tomtomKey) recalculateFrom(lastGpsPoint, { automatic: true });
    }, 60_000);
    handleNavigationPosition(position, { forceCamera: true });
    gpsWatchId = navigator.geolocation.watchPosition(handleNavigationPosition, () => {
      updateGpsQuality(null);
      message.textContent = tr('Position GPS perdue. Vérifie les réglages de localisation.', 'GPS location lost. Check location settings.');
    }, { enableHighAccuracy: true, maximumAge: 1_000, timeout: 20_000 });
    if (navigator.wakeLock?.request) {
      try { screenWakeLock = await navigator.wakeLock.request('screen'); } catch { /* La navigation reste active si le verrou est indisponible. */ }
    }
  }, (error) => {
    setRouteModeControlsDisabled(false);
    message.textContent = error.code === 1
      ? tr('Autorise la localisation pour démarrer le suivi GPS.', 'Allow location access to start GPS tracking.')
      : tr('Position GPS introuvable. Réessaie dans un endroit dégagé.', 'GPS location not found. Try again in an open area.');
    updateRouteButton();
  }, { enableHighAccuracy: true, timeout: 15_000, maximumAge: 5_000 });
};

routeConfirmButton.addEventListener('click', async () => {
  if (!origin || !destination) return;
  if (routeCalculated) {
    startNavigation();
    return;
  }
  routeConfirmButton.disabled = true;
  setRouteModeControlsDisabled(true);
  const vehicle = routeMode === 'car' ? tr('voiture', 'car') : tr('camion', 'truck');
  routeConfirmButton.textContent = tr(`Calcul du trajet ${vehicle}…`, `Calculating ${vehicle} route…`);
  routeStateText.textContent = tr('Calcul du trajet', 'Calculating route');
  message.textContent = tr(`Calcul du trajet ${vehicle}…`, `Calculating ${vehicle} route…`);
  try {
  const { route } = await getRoute(origin.coordinates);
    activeRoute = route;
    routeSteps = routeStepsFor(route);
    renderRouteSteps();
    currentStepIndex = Math.max(0, routeSteps.findIndex((step) => step.maneuver?.type === 'depart'));
    lastProgressMeters = 0;
    spokenStages.clear();
    restrictionWarning.hidden = !route.properties?.criticalNotices?.length;
    restrictionAcknowledge.checked = false;
    renderRoute(route);
    routeSummary.replaceChildren();
    const metrics = document.createElement('span');
    metrics.textContent = `${(route.distance / 1000).toFixed(1)} km · ${formatDuration(route.duration)}`;
    const caveat = document.createElement('small');
    caveat.textContent = routeSummaryDescription(route);
    routeSummary.append(metrics, caveat);
    routeSummary.hidden = false;
    routeCalculated = true;
    updateNavigationStep(origin.coordinates, { speak: false });
    routeStateText.textContent = tr('Trajet prêt à confirmer', 'Route ready to confirm');
    message.textContent = routeCapabilitiesMessage(route);
  } catch (error) {
    routeStateText.textContent = tr('Trajet indisponible', 'Route unavailable');
    message.textContent = tr(`Le calcul pour ${vehicle} a échoué : ${error.message || 'vérifie la connexion puis réessaie.'}`, `${vehicle[0].toUpperCase()}${vehicle.slice(1)} route calculation failed: ${error.message || 'check your connection and try again.'}`);
  } finally {
    if (!navigationActive) setRouteModeControlsDisabled(false);
    updateRouteButton();
  }
});
navigationRecalculate.addEventListener('click', () => {
  if (lastGpsPoint) recalculateFrom(lastGpsPoint);
});
navigationStop.addEventListener('click', stopNavigation);

const normalizedGeocodeText = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const validCoordinates = (coordinates) => Array.isArray(coordinates) && coordinates.length >= 2
  && Number.isFinite(Number(coordinates[0])) && Number.isFinite(Number(coordinates[1]))
  && Math.abs(Number(coordinates[0])) <= 180 && Math.abs(Number(coordinates[1])) <= 90;
const searchTomTomAddresses = async (query, center) => {
  const url = new URL(`https://api.tomtom.com/search/2/geocode/${encodeURIComponent(query)}.json`);
  for (const [key, value] of Object.entries({
    key: tomtomKey, countrySet: 'CA', limit: '10', lat: String(center[1]), lon: String(center[0]),
    language: language === 'fr' ? 'fr-CA' : 'en-CA',
  })) url.searchParams.set(key, value);
  const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error('TomTom geocoding indisponible');
  const data = await response.json();
  return (data.results || []).flatMap((result) => {
    const position = result.position;
    const coordinates = position && [Number(position.lon), Number(position.lat)];
    if (!validCoordinates(coordinates)) return [];
    const address = result.address || {};
    const label = address.freeformAddress || [address.streetNumber, address.streetName, address.municipality, address.countrySubdivisionName, address.postalCode]
      .filter(Boolean).join(', ');
    if (!label) return [];
    const confidence = Number.isFinite(result.matchConfidence?.score) ? result.matchConfidence.score : null;
    const precision = result.type || 'Address';
    const quality = precision === 'Point Address'
      ? tr('Adresse précise', 'Address-level point')
      : precision === 'Address Range'
        ? tr('Position estimée sur le tronçon', 'Estimated position on street segment')
        : precision === 'Street'
          ? tr('Rue seulement · numéro non confirmé', 'Street only · number not confirmed')
          : precision === 'Cross Street'
            ? tr('Intersection', 'Intersection')
            : tr('Secteur général', 'General area');
    const confidenceText = confidence === null ? ''
      : ` · ${tr('correspondance', 'match')} ${Math.round(confidence * 100)}%${confidence < 0.7 ? ` · ${tr('à vérifier', 'verify carefully')}` : ''}`;
    return [{
      label, coordinates, source: 'TomTom', precision, confidence, zoom: precision === 'Point Address' ? 18 : precision === 'Address Range' ? 17 : 14,
      detail: `${quality}${confidenceText}`,
    }];
  });
};
const searchOpenStreetMapPlaces = async (query, center) => {
  const params = new URLSearchParams({
    q: query, lat: String(center[1]), lon: String(center[0]), zoom: String(Math.round(map.getZoom())),
    countrycode: 'ca', lang: language, limit: '10',
  });
  const response = await fetch(`https://photon.komoot.io/api/?${params}`, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error('OpenStreetMap geocoding indisponible');
  const data = await response.json();
  return (data.features || []).flatMap((feature) => {
    const coordinates = feature.geometry?.coordinates?.map(Number);
    if (!validCoordinates(coordinates)) return [];
    const properties = feature.properties || {};
    const streetAddress = [properties.housenumber, properties.street].filter(Boolean).join(' ');
    const parts = [properties.name, streetAddress || properties.street, properties.city || properties.locality || properties.district,
      properties.postcode, properties.state, properties.country].filter(Boolean);
    const label = parts.filter((part, index) => parts.findIndex((other) => normalizedGeocodeText(other) === normalizedGeocodeText(part)) === index).join(', ');
    if (!label) return [];
    const hasNumber = Boolean(properties.housenumber);
    return [{
      label, coordinates, source: 'OpenStreetMap', precision: hasNumber ? 'House number' : properties.type || 'Place',
      confidence: null, zoom: hasNumber ? 18 : properties.type === 'street' ? 16 : 14,
      detail: hasNumber
        ? tr('Adresse numérotée · OpenStreetMap', 'Numbered address · OpenStreetMap')
        : tr('Lieu ou rue · vérifie l’épingle', 'Place or street · check the pin'),
    }];
  });
};
const mergeGeocodeResults = (tomtomResults, osmResults) => {
  const merged = [];
  for (const result of [...tomtomResults, ...osmResults]) {
    const labelKey = normalizedGeocodeText(result.label);
    const duplicate = merged.some((item) => normalizedGeocodeText(item.label) === labelKey);
    if (!duplicate) merged.push(result);
  }
  return merged.slice(0, 12);
};
let addressSearchTimer;
let addressSearchSequence = 0;
let lastSuggestedQuery = '';
destinationQuery.addEventListener('input', () => {
  clearTimeout(addressSearchTimer);
  const query = destinationQuery.value.trim();
  if (query.length < 3) {
    lastSuggestedQuery = '';
    destinationResults.hidden = true;
    destinationResults.replaceChildren();
    return;
  }
  addressSearchTimer = setTimeout(() => {
    if (query === lastSuggestedQuery) return;
    lastSuggestedQuery = query;
    destinationForm.requestSubmit();
  }, 400);
});
destinationForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const query = destinationQuery.value.trim();
  if (query.length < 3) return;
  const searchSequence = ++addressSearchSequence;

  const submitButton = destinationForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  submitButton.textContent = '…';
  destinationResults.hidden = false;
  destinationResults.replaceChildren();
  destinationResults.textContent = searchMode === 'origin' ? tr('Recherche du point de départ…', 'Searching for starting point…') : tr('Recherche de la destination…', 'Searching for destination…');

  try {
    const center = map.getCenter().toArray();
    const [tomtomOutcome, osmOutcome] = await Promise.allSettled([
      tomtomKey ? searchTomTomAddresses(query, center) : Promise.resolve([]),
      searchOpenStreetMapPlaces(query, center),
    ]);
    if (searchSequence !== addressSearchSequence || query !== destinationQuery.value.trim()) return;
    const tomtomResults = tomtomOutcome.status === 'fulfilled' ? tomtomOutcome.value : [];
    const osmResults = osmOutcome.status === 'fulfilled' ? osmOutcome.value : [];
    const results = mergeGeocodeResults(tomtomResults, osmResults);
    if (!results.length) {
      if (tomtomOutcome.status === 'rejected' && osmOutcome.status === 'rejected') throw new Error('services de recherche indisponibles');
      destinationResults.textContent = tr('Aucun résultat. Essaie une adresse plus complète.', 'No results. Try a more complete address.');
      return;
    }

    destinationResults.replaceChildren(...results.map((result) => {
      const button = document.createElement('button');
      button.type = 'button';
      const mainLabel = document.createElement('strong');
      mainLabel.className = 'geocode-result-label';
      mainLabel.textContent = result.label;
      const detail = document.createElement('small');
      detail.className = 'geocode-result-detail';
      detail.textContent = result.detail;
      button.append(mainLabel, detail);
      button.addEventListener('click', () => {
        const selected = { label: result.label, coordinates: result.coordinates, source: result.source, precision: result.precision, confidence: result.confidence };
        if (searchMode === 'origin') {
          origin = selected;
          if (positionMarker) positionMarker.remove();
          positionMarker = null;
          positionMarkerElement = null;
          lastGpsHeading = null;
          positionMarker = new Marker({ color: '#4c876a' }).setLngLat(origin.coordinates).addTo(map);
          localStorage.setItem('truck-origin-v1', JSON.stringify(origin));
          originLabel.textContent = origin.label;
          message.textContent = tr(`Départ sélectionné : ${origin.label}.`, `Starting point selected: ${origin.label}.`);
        } else {
          destination = selected;
          placeDestinationMarker(destination.coordinates);
          localStorage.setItem('truck-destination-v1', JSON.stringify(destination));
          destinationLabel.textContent = destination.label;
          message.textContent = result.detail.includes('estimée') || result.detail.includes('Estimated')
            ? tr(`Point approximatif : ${destination.label}. Déplace l’épingle à l’entrée exacte si nécessaire.`, `Approximate point: ${destination.label}. Move the pin to the exact entrance if needed.`)
            : tr(`Destination sélectionnée : ${destination.label}. Vérifie l’épingle et déplace-la à l’entrée exacte si nécessaire.`, `Destination selected: ${destination.label}. Check the pin and move it to the exact entrance if needed.`);
        }
        clearPlannedRoute();
        map.flyTo({ center: selected.coordinates, zoom: result.zoom, essential: true });
        destinationResults.hidden = true;
        routeStateText.textContent = origin && destination ? tr('Départ et destination définis', 'Start and destination set') : tr('Point sélectionné', 'Location selected');
        if (searchMode === 'origin') {
          destinationQuery.value = '';
          setSearchMode('destination');
        } else {
          destinationQuery.value = destination.label;
        }
      });
      return button;
    }));
    if (tomtomKey && tomtomOutcome.status === 'rejected' && osmResults.length) {
      const fallbackNote = document.createElement('small');
      fallbackNote.className = 'geocode-fallback-note';
      fallbackNote.textContent = tr('Résultats de secours OpenStreetMap; vérifie bien le point.', 'Fallback OpenStreetMap results; check the pin carefully.');
      destinationResults.append(fallbackNote);
    }
  } catch {
    if (searchSequence === addressSearchSequence && query === destinationQuery.value.trim()) {
      destinationResults.textContent = tr('Recherche indisponible. Vérifie la connexion et réessaie.', 'Search unavailable. Check your connection and try again.');
    }
  } finally {
    if (searchSequence === addressSearchSequence) {
      submitButton.disabled = false;
      submitButton.textContent = '→';
    }
  }
});

const profileForm = document.querySelector('#truck-profile');
const closeProfile = () => {
  profilePanel.hidden = true;
  profileOpen.setAttribute('aria-expanded', 'false');
};
profileOpen.addEventListener('click', () => {
  const opening = profilePanel.hidden;
  profilePanel.hidden = !opening;
  profileOpen.setAttribute('aria-expanded', String(opening));
});
document.querySelector('#profile-close').addEventListener('click', closeProfile);
const selectRouteMode = (selectedMode) => {
  if (navigationActive) {
    routeModeSelect.value = routeMode;
    return;
  }
  const nextMode = selectedMode === 'car' ? 'car' : 'truck';
  if (nextMode === routeMode) return;
  routeMode = nextMode;
  localStorage.setItem('route-mode-v1', routeMode);
  applyLanguage();
  if (map.getLayer('truck-network-layer') && routeMode === 'car') {
    map.setLayoutProperty('truck-network-layer', 'visibility', 'none');
    truckLayerToggle.setAttribute('aria-pressed', 'false');
    truckLegend.hidden = true;
  }
  if (lastGpsPoint) updatePositionMarker(lastGpsPoint, lastGpsHeading ?? 0);
  if (routeCalculated) {
    clearPlannedRoute();
    routeStateText.textContent = tr('Mode modifié · trajet à recalculer', 'Mode changed · route needs recalculating');
    message.textContent = tr('Le type de véhicule a changé. Confirme à nouveau le trajet pour appliquer ce mode.', 'Vehicle type changed. Confirm the route again to apply this mode.');
  } else {
    message.textContent = routeMode === 'car'
      ? tr('Mode voiture sélectionné : itinéraire le plus rapide avec le trafic en direct si disponible.', 'Car mode selected: fastest route with live traffic when available.')
      : tr('Mode camion sélectionné : itinéraire adapté au profil et aux restrictions camion.', 'Truck mode selected: route adapted to the vehicle profile and truck restrictions.');
  }
};
routeModeSelect.addEventListener('change', () => selectRouteMode(routeModeSelect.value));
routeModeTruckButton.addEventListener('click', () => selectRouteMode('truck'));
routeModeCarButton.addEventListener('click', () => selectRouteMode('car'));
const savedProfile = localStorage.getItem('truck-profile-v1');
if (savedProfile) {
  try {
    const profile = JSON.parse(savedProfile);
    if (profile.length === 24 && profile.width === 102 && profile.height === 13 && profile.gvwr >= 19499 && profile.gvwr <= 19501) {
      profile.length = 25;
      profile.gvwr = 19500;
      localStorage.setItem('truck-profile-v1', JSON.stringify(profile));
    }
    for (const [name, value] of Object.entries(profile)) {
      const field = profileForm.elements.namedItem(name);
      if (field && Number.isFinite(value)) field.value = String(value);
    }
    message.textContent = tr('Profil du camion chargé depuis cet appareil.', 'Truck profile loaded from this device.');
  } catch {
    localStorage.removeItem('truck-profile-v1');
  }
}

profileForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const profile = Object.fromEntries(new FormData(profileForm).entries());
  for (const key of Object.keys(profile)) profile[key] = Number(profile[key]);
  localStorage.setItem('truck-profile-v1', JSON.stringify(profile));
  message.textContent = tr('Profil du camion enregistré sur cet appareil.', 'Truck profile saved on this device.');
  closeProfile();
});

locateButton.addEventListener('click', () => {
  if (navigationActive && lastGpsPoint) {
    navigationFollow = true;
    navigationZoom = map.getMaxZoom();
    const bearing = Number.isFinite(lastGpsHeading) ? lastGpsHeading : map.getBearing();
    map.easeTo({ center: lastGpsPoint, zoom: navigationZoom, bearing, duration: 850, essential: true });
    message.textContent = tr('Carte recentrée au zoom rapproché.', 'Map recentered at close zoom.');
    return;
  }
  if (!('geolocation' in navigator)) {
    message.textContent = tr('La localisation n’est pas disponible dans ce navigateur.', 'Location is not available in this browser.');
    return;
  }
  locateButton.disabled = true;
  message.textContent = tr('Recherche de la position GNSS…', 'Getting GNSS location…');
  navigator.geolocation.getCurrentPosition(({ coords }) => {
    const point = [coords.longitude, coords.latitude];
    if (positionMarker) positionMarker.remove();
    positionMarker = null;
    positionMarkerElement = null;
    lastGpsHeading = Number.isFinite(coords.heading) ? coords.heading : null;
    origin = { label: tr('Ma position actuelle', 'My current location'), coordinates: point };
    localStorage.setItem('truck-origin-v1', JSON.stringify(origin));
    originLabel.textContent = origin.label;
    updatePositionMarker(point, lastGpsHeading);
    map.flyTo({ center: point, zoom: Math.min(16, map.getMaxZoom()), essential: true });
    message.textContent = tr('Départ défini à ta position actuelle.', 'Starting point set to your current location.');
    routeStateText.textContent = destination ? tr('Départ et destination définis', 'Start and destination set') : tr('Départ défini', 'Starting point set');
    clearPlannedRoute();
    locateButton.disabled = false;
  }, (error) => {
    message.textContent = error.code === 1
      ? tr('Localisation refusée. Autorise l’accès à la position dans les réglages du navigateur.', 'Location denied. Allow location access in your browser settings.')
      : tr('Position introuvable. Vérifie le GPS et réessaie.', 'Location not found. Check GPS and try again.');
    locateButton.disabled = false;
  }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 10000 });
});

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`));
}
