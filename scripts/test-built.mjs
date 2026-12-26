// Serve the built Worker without Wrangler's live-reload proxy. Test state only.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';

const { TRAVEL_TEST_STATE: state, TEST_BASE_URL: base } = process.env;
if (!state || base !== 'http://127.0.0.1:8791' || !state.startsWith(resolve('work', 'verification-'))) {
    throw Error('Run through npm run test:built');
}
const requireFromWrangler = createRequire(import.meta.resolve('wrangler'));
const { Miniflare } = requireFromWrangler('miniflare');
const root = resolve('dist/server');
const config = JSON.parse(readFileSync(resolve(root, 'wrangler.json'), 'utf8'));
// Check emitted JavaScript, including worker assets that Vite's chunk warning skips.
const client = resolve(root, config.assets.directory);
const scripts = readdirSync(client, {recursive:true})
    .filter(file => /\.m?js$/.test(file))
    .map(file => ({file, size:statSync(resolve(client,file)).size}))
    .sort((a,b) => b.size - a.size);
if (!scripts.length) throw Error('No client JavaScript found');
const largest = scripts[0];
if (largest.size > 500_000) throw Error(`Client JavaScript exceeds 500 kB: ${largest.file} (${largest.size} bytes)`);
console.log(`PASS ${scripts.length} client scripts within 500 kB. Largest: ${largest.file} (${largest.size} bytes)`);
const files = readdirSync(root, {recursive:true}).filter(file => file !== config.main && /\.m?js$/.test(file));
const server = new Miniflare({
    host:'127.0.0.1', port:8791, name:config.name,
    compatibilityDate:config.compatibility_date, compatibilityFlags:config.compatibility_flags,
    assets:{directory:client, workerName:config.name, routerConfig:{has_user_worker:true}},
    modulesRoot:root,
    modules:[config.main,...files].map(file => ({type:'ESModule',path:resolve(root,file)})),
    d1Databases:['DB'], d1Persist:resolve(state,'v3/d1'),
    r2Buckets:['BUCKET'], r2Persist:resolve(state,'v3/r2'),
    outboundService:() => new Response('External requests disabled',{status:403}),
});
console.log((await server.ready).href);
