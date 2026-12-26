import type { Itinerary } from './model';
import { readTransport, routeEndpoint, type SavedTransport } from './transport.ts';

type Incoming = Pick<Itinerary, 'transport_mode' | 'transport_minutes' | 'transport_plan'>;

// Keep the same stable order as the day view, including stops with no fixed time.
export function compareStops(a: Itinerary, b: Itinerary) {
    return a.date.localeCompare(b.date) ||
        (a.sort_order ?? Number.MAX_SAFE_INTEGER) - (b.sort_order ?? Number.MAX_SAFE_INTEGER) ||
        (a.time || '99:99').localeCompare(b.time || '99:99');
}

function predecessors(stops: Itinerary[]) {
    const result = new Map<string, Itinerary>();
    const ordered = [...stops].sort(compareStops);
    ordered.forEach((stop, i) => {
        const previous = ordered[i - 1];
        if (previous?.date === stop.date) result.set(stop.id, previous);
    });
    return result;
}

function endpoint(stop?: Itinerary) {
    if (!stop) return '';
    if (stop.lat == null || stop.lng == null) return stop.title;
    return routeEndpoint({ name: stop.title, lat: stop.lat, lng: stop.lng });
}

function sameStop(a?: Itinerary, b?: Itinerary) {
    return a?.id === b?.id && a?.date === b?.date && endpoint(a) === endpoint(b)
        && (a?.address ?? '') === (b?.address ?? '');
}

function matches(plan: SavedTransport, previous: Itinerary | undefined, stop: Itinerary) {
    return !!previous && !plan.review && plan.from === endpoint(previous) && plan.to === endpoint(stop);
}

// Older backups can already have mismatched endpoints. Never present those as current.
export function dayStops(stops: Itinerary[]) {
    const ordered = [...stops].sort(compareStops);
    return ordered.map((stop, i) => {
        const plan = readTransport(stop.transport_plan);
        if (!plan) return stop;
        const previous = ordered[i - 1];
        return matches(plan, previous, stop) ? stop : { ...stop, ...pendingTransport(previous, stop, plan) };
    });
}

function pendingTransport(previous: Itinerary | undefined, stop: Itinerary, plan: SavedTransport | null): Incoming {
    const archived: SavedTransport = plan ?? {
        from: endpoint(previous).slice(0, 230), to: endpoint(stop).slice(0, 230), source: 'manual',
        option: { label: stop.transport_mode || '', minutes: stop.transport_minutes ?? null, steps: [] },
    };
    return {
        transport_mode: '', transport_minutes: null,
        transport_plan: JSON.stringify({ ...archived, review: true }),
    };
}

// The caller supplies the unmodified day and the order it displayed. A stale
// or mixed-day request must never overwrite a newer route or drop a stop.
export const staleOrder = '行程已更新，請重新載入後再排序。';
export function reorderDay(stops: Itinerary[], original: string[], order: string[]) {
    const sorted = [...stops].sort(compareStops);
    const ids = new Map(sorted.map(s=>[s.id,s]));
    if (sorted.length < 2 || sorted.length !== original.length || sorted.length !== order.length ||
        new Set(order).size !== order.length || order.some(id=>!ids.has(id)) ||
        sorted.some((s,i)=>s.id!==original[i] || s.trip_id!==sorted[0].trip_id || s.date!==sorted[0].date))
        throw Error(staleOrder);
    const prior = predecessors(sorted);
    return order.map((id,sort_order) => {
        const stop = ids.get(id)!;
        const before = prior.get(id);
        const after = ids.get(order[sort_order-1]);
        const changed = before?.id !== after?.id;
        const leg = changed && (stop.transport_mode || stop.transport_minutes != null || stop.transport_plan)
            ? pendingTransport(before,stop,readTransport(stop.transport_plan)) : {};
        return {...stop,...leg,sort_order};
    });
}

/** Compare one trip before and after an insert, update or deletion. No IDs are saved in the plan. */
export function legChanges(stops: Itinerary[], id: string, change: Partial<Itinerary> | null) {
    const before = new Map(stops.map(stop => [stop.id, stop]));
    const after = new Map(before);
    if (change) after.set(id, { ...before.get(id), ...change, id } as Itinerary);
    else after.delete(id);
    const prior = predecessors(stops);
    const current = predecessors([...after.values()]);
    const updates = new Map<string, Incoming>();
    for (const [key, stop] of after) {
        const old = before.get(key);
        if (!old) continue;
        const changed = !sameStop(old, stop) || !sameStop(prior.get(key), current.get(key));
        if (!changed && key !== id) continue;
        if (key === id && change?.transport_plan !== undefined && change.transport_plan !== old.transport_plan) {
            // A freshly saved plan already identifies its endpoints.
            continue;
        }
        const previous = prior.get(key);
        const plan = readTransport(old.transport_plan);
        const pending = plan && !matches(plan, previous, old);
        const explicit = (old.transport_mode ?? '') !== (stop.transport_mode ?? '') ||
            (old.transport_minutes ?? null) !== (stop.transport_minutes ?? null);
        if (pending && !stop.transport_mode && stop.transport_minutes == null) {
            // An unrelated edit of a legacy row must not erase its archived notes.
            updates.set(key, pendingTransport(previous, old, plan));
        } else if (explicit && plan) {
            const sameMode = old.transport_mode === stop.transport_mode;
            const adjusted = sameMode && !pending && !changed && plan.source === 'manual'
                ? { ...plan, option: { ...plan.option, minutes: stop.transport_minutes ?? null } }
                : null;
            updates.set(key, { transport_plan: adjusted ? JSON.stringify(adjusted) : '' });
        } else if (changed && !explicit && (old.transport_mode || old.transport_minutes != null || old.transport_plan)) {
            updates.set(key, pendingTransport(previous, old, plan));
        }
    }
    return updates;
}
