import { maplibreGL } from '@maplibre/maplibre-gl-leaflet';
import { setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-csp-worker.js?url';

// Both the Leaflet bridge and the CSP worker must use the same MapLibre version.
setWorkerUrl(workerUrl);
export { maplibreGL };
