'use client';
import { useEffect, useRef, useState } from 'react';
import { footprintLabel } from '../lib/footprints';
import type { Place } from '../lib/model';
import type * as Leaflet from 'leaflet';
import type { StyleSpecification } from 'maplibre-gl';
import { localizeBasemap } from '../lib/map-language';
import { useLanguage } from './language-provider';

// Leave room for zoom, reset and attribution around numbered routes on small maps.
function fitPlaces(map: Leaflet.Map, places: Place[], numbered: boolean) {
    const padding: Leaflet.FitBoundsOptions = numbered
        ? { paddingTopLeft: [58, 74], paddingBottomRight: [24, 36] }
        : { padding: [24, 24] };
    map.fitBounds(places.map(p => [p.lat, p.lng]), { ...padding, maxZoom: 14 });
}

function fitWorld(map: Leaflet.Map, places: Place[]) {
    if (places.length) {
        map.fitBounds(places.map(p => [p.lat,p.lng]), {padding:[32,32], maxZoom:4, animate:false});
    } else map.setView([25,70],2);
}

let basemap: Promise<StyleSpecification> | undefined;
function loadBasemap() {
    return basemap ??= fetch('https://tiles.openfreemap.org/styles/liberty').then(response => {
        if (!response.ok) throw new Error('Basemap request failed');
        return response.json() as Promise<StyleSpecification>;
    }).catch(error => { basemap = undefined; throw error; });
}
export default function WorldMap({ places, onPick, onSelectPlace, fit = false, focus, route, numbers, activeLeg, scrollWheelZoom = false }: {
    places: Place[];
    fit?: boolean;
    scrollWheelZoom?: boolean;
    route?: (Place | null)[];
    activeLeg?: [Place,Place];
    numbers?: Record<string, number>;
    focus?: Place | null;
    onPick?: (lat: number, lng: number) => void;
    onSelectPlace?: (place: Place) => void;
}) {
    const { language, t } = useLanguage();
    const baseLayer = useRef<Leaflet.MaplibreGL | null>(null);
    const holder = useRef<HTMLDivElement>(null), map = useRef<Leaflet.Map | null>(null), layer = useRef<Leaflet.LayerGroup | null>(null), pick = useRef(onPick), selectPlace = useRef(onSelectPlace);
    useEffect(() => {
        pick.current = onPick;
        selectPlace.current = onSelectPlace;
    }, [onPick, onSelectPlace]);
    const [ready, setReady] = useState(false), [failed, setFailed] = useState(false);
    useEffect(() => {
        let disposed = false;
        let observer: ResizeObserver | undefined;
        import('leaflet').then(L => {
            if (disposed || !holder.current)
                return;
            // The bridge queues transition frames that can outlive a route change.
            const zoomAnimation = false;
            const m = L.map(holder.current, { worldCopyJump: true, minZoom: fit ? 2 : 0, maxZoom: 18, scrollWheelZoom, zoomAnimation }).setView([25, 70], 2);
            map.current = m;
            layer.current = L.layerGroup().addTo(m);
            m.on('click', e => pick.current?.(Number(e.latlng.lat.toFixed(5)), Number(((e.latlng.lng + 540) % 360 - 180).toFixed(5))));
            setReady(true);
            observer = new ResizeObserver(() => m.invalidateSize());
            observer.observe(holder.current);
        }).catch(() => { if (!disposed) setFailed(true); });
        return () => { disposed = true; observer?.disconnect(); map.current?.remove(); map.current = null; baseLayer.current = null; setReady(false); };
    }, [scrollWheelZoom,fit]);
    useEffect(() => {
        if (!ready || !holder.current) return;
        for (const [selector, label] of [['.leaflet-control-zoom-in', t('放大地圖')], ['.leaflet-control-zoom-out', t('縮小地圖')]]) {
            const button = holder.current.querySelector(selector);
            button?.setAttribute('aria-label', label);
            button?.setAttribute('title', label);
        }
    }, [ready, t]);
    useEffect(() => {
        const currentMap = map.current;
        if (!ready || !currentMap) return;
        let cancelled = false;
        Promise.all([import('../lib/map-renderer'), loadBasemap()]).then(([{ maplibreGL }, style]) => {
            if (cancelled) return;
            const localized = localizeBasemap(style, language);
            if (baseLayer.current) {
                baseLayer.current.getMaplibreMap().setStyle(localized);
            } else {
                const base = maplibreGL({ style: localized, attributionControl: false });
                // Use Leaflet's layer event lifecycle instead of the bridge's uncancellable
                // resize frame. Removal detaches this handler with the other layer events.
                const events = base.getEvents?.();
                if (events) base.getEvents = () => ({...events, resize: () => {
                    const size=base.getSize();
                    const container=base.getContainer();
                    container.style.width=size.x+'px';
                    container.style.height=size.y+'px';
                    base.getMaplibreMap().resize();
                }});
                base.addTo(currentMap);
                baseLayer.current = base;
                currentMap.attributionControl.addAttribution('<a href="https://openfreemap.org/">OpenFreeMap</a> · © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>');
                base.getMaplibreMap().on('error', event => { console.warn('Map data could not load: ' + event.error.message); setFailed(true); });
            }
            setFailed(false);
        }).catch(error => { if (!cancelled) { console.warn('Map could not initialize: ' + String(error)); setFailed(true); } });
        return () => { cancelled = true; };
    }, [ready, language]);
    useEffect(() => { if (!ready || !layer.current)
        return; import('leaflet').then(L => { if (!layer.current || !map.current)
        return; layer.current.clearLayers();
    for (let i = 1; i < (route?.length || 0); i++) {
        const a = route?.[i-1], b = route?.[i];
        if (a && b) {
            const active = a.id === activeLeg?.[0].id && b.id === activeLeg?.[1].id;
            L.polyline([[a.lat,a.lng],[b.lat,b.lng]], {color:active?'#1769aa':'#347878',weight:active?6:4,opacity:activeLeg&&!active?.35:1,dashArray:'7 6',interactive:false}).addTo(layer.current);
        }
    }
    for (const p of places) {
        const marker = L.circleMarker([p.lat, p.lng], { radius: 8, color: '#fff', weight: 3, fillColor: focus?.id === p.id ? '#347878' : '#e58d32', fillOpacity: 1 }).addTo(layer.current);
        const label = document.createElement('span');
        label.textContent = p.name === p.city ? footprintLabel(p) : p.name + ' · ' + p.city;
        if (numbers?.[p.id]) marker.bindTooltip(String(numbers[p.id]), {permanent:true,direction:'center',className:'route-number'});
        if (!numbers?.[p.id]) marker.bindTooltip(label);
        marker.on('click', e => { L.DomEvent.stopPropagation(e); selectPlace.current?.(p); });
    }
    if (activeLeg) map.current.fitBounds(activeLeg.map(p=>[p.lat,p.lng]),{padding:[35,35],maxZoom:15});
    else if (focus) map.current.setView([focus.lat, focus.lng], 15);
    else if (fit && places.length) fitPlaces(map.current, places, !!numbers);
    else if (!fit) fitWorld(map.current,places);
    }); }, [ready, places, fit, focus, route, numbers, activeLeg]);
    return <div className="map-wrap"><div className="world-map" ref={holder} aria-label={t("互動世界地圖")}/>{failed && <div className="map-warning">{t("地圖暫時無法載入，仍可從下方查看走過的地方。")}</div>}<button type="button" className="map-reset button" onClick={() => { if (fit && places.length && map.current) fitPlaces(map.current, places, !!numbers); else if (map.current) fitWorld(map.current,places); }}>{fit && places.length ? t("全部站點") : t("世界全覽")}</button></div>;
}
