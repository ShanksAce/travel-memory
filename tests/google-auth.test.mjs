import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as modules from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

// The route modules normally get these exports from the Worker and Next.js.
const origin = 'https://journal.example';
export const env = { APP_ORIGIN: origin, GOOGLE_CLIENT_ID: crypto.randomUUID(), GOOGLE_CLIENT_SECRET: crypto.randomUUID() };
export const checkOrigin = request => assert.equal(request.headers.get('origin'),origin);
let token;
export const cookies = () => ({ get: () => ({value:token}) });

test('Google sign-up is gated and distinct identities can sign in independently', {
    skip: !modules.registerHooks && 'Module hooks require Node 22.15 or later',
}, async t => {
    const db = new DatabaseSync(':memory:');
    t.after(() => db.close());
    db.exec(readFileSync(new URL('../drizzle/0001_standalone_auth.sql', import.meta.url), 'utf8'));
    db.exec('ALTER TABLE users ADD COLUMN google_sub TEXT; CREATE UNIQUE INDEX idx_users_google_sub ON users(google_sub);');
    env.DB = {
        prepare(sql) {
            const statement = db.prepare(sql);
            return { bind: (...args) => ({
                first: () => statement.get(...args),
                run: () => statement.run(...args),
            }) };
        },
    };

    // Scope the runtime stubs to this test process. Google traffic never leaves the process.
    const hooks = modules.registerHooks({ resolve(specifier, context, next) {
        if (specifier === 'cloudflare:workers' || specifier === 'next/headers' || specifier.endsWith('/lib/server')) {
            return { url: import.meta.url, shortCircuit: true };
        }
        if (specifier.includes('/lib/auth') && !specifier.endsWith('.ts')) return next(specifier + '.ts', context);
        return next(specifier, context);
    } });
    t.after(() => hooks.deregister());
    const { GET: begin } = await import('../app/api/auth/google/route.ts');
    const { GET: complete } = await import('../app/api/auth/google/callback/route.ts');
    const { POST: passwordSignup } = await import('../app/api/auth/register/route.ts');
    const denied = await passwordSignup(new Request(origin+'/api/auth/register',{method:'POST',headers:{Origin:origin},body:'{}'}));
    assert.equal(denied.status,403);
    const profile = { sub: 'test-owner', email: 'travel.test.fixture@gmail.com', email_verified: true };
    const provider = t.mock.method(globalThis, 'fetch', async url => {
        if (url === 'https://oauth2.googleapis.com/token') return Response.json({ access_token: crypto.randomUUID() });
        assert.equal(url, 'https://openidconnect.googleapis.com/v1/userinfo');
        return Response.json(profile);
    });

    const destination = '/settings?panel=account#profile';
    const users = () => db.prepare('SELECT id, google_sub FROM users').all();
    async function attempt(mode, { cancel = false, success = false } = {}) {
        const start = new URL('/api/auth/google', origin);
        start.search = new URLSearchParams({ mode, return_to: destination });
        const response = await begin(new Request(start));
        assert.equal(response.status, 302);
        const google = new URL(response.headers.get('location'));
        assert.equal(google.hostname, 'accounts.google.com');
        assert.ok(!google.searchParams.has('return_to'));
        const callback = new URL(google.searchParams.get('redirect_uri'));
        callback.searchParams.set('state', google.searchParams.get('state'));
        if (!cancel) callback.searchParams.set('code', 'test-code');
        const cookie = response.headers.get('set-cookie').split(';')[0];
        const result = await complete(new Request(callback, { headers: { cookie } }));
        const target = new URL(result.headers.get('location'));
        assert.equal(target.origin, origin);
        assert.equal(result.status, 302);
        assert.equal(result.headers.getSetCookie().some(c => c.startsWith('travel_memory_session=')), success);
        if (success) {
            assert.equal(target.href, origin + destination);
            token = result.headers.getSetCookie().find(c=>c.startsWith('travel_memory_session=')).split(';')[0].split('=')[1];
            const {getCurrentUser} = await import('../lib/auth.ts');
            assert.equal((await getCurrentUser()).email,profile.email);
            db.exec("UPDATE sessions SET expires_at='2000-01-01T00:00:00.000Z'");
            assert.equal(await getCurrentUser(),null);
        } else {
            assert.equal(target.pathname, mode === 'register' ? '/signup' : '/signin');
            assert.equal(target.searchParams.get('google_error'), '1');
            assert.equal(target.searchParams.get('return_to'), destination);
        }
    }

    await attempt('register', { cancel: true });
    assert.equal(provider.mock.callCount(), 0);
    await attempt('login');
    await attempt('register');
    assert.deepEqual(users(), []);
    env.GOOGLE_SIGNUP_ALLOWLIST = profile.email;
    await attempt('register', { success: true });
    const original = users();
    assert.equal(original.length, 1);
    await attempt('register');
    await attempt('login', { success: true });
    profile.sub = 'different-account';
    await attempt('login');
    profile.email = 'another.test.fixture@gmail.com';
    await attempt('login');
    await attempt('register');
    assert.deepEqual(users(), original);

    env.GOOGLE_SIGNUP_ALLOWLIST = 'travel.test.fixture@gmail.com, ANOTHER.test.fixture@gmail.com ';
    profile.email_verified = false;
    await attempt('register');
    profile.email_verified = true;
    await attempt('register', { success: true });
    await attempt('register');
    await attempt('login', { success: true });
    assert.equal(users().length, 2);
    profile.email = 'travel.test.fixture@gmail.com';
    await attempt('login');
    profile.sub = 'test-owner';
    delete env.GOOGLE_SIGNUP_ALLOWLIST;
    await attempt('login', { success: true });
    assert.deepEqual(users().find(u => u.id === original[0].id), original[0]);
    db.exec("DELETE FROM sessions; DELETE FROM users WHERE google_sub='different-account'");

    // An owner who first registered with a password can still link the same verified Gmail.
    db.exec('UPDATE users SET google_sub = NULL');
    profile.email = 'travel.test.fixture@gmail.com';
    profile.email_verified = false;
    await attempt('login');
    assert.equal(users()[0].google_sub, null);
    profile.email_verified = true;
    await attempt('login', { success: true });
    assert.equal(users()[0].google_sub, profile.sub);
    assert.equal(users()[0].id, original[0].id);
});
