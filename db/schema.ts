import { sqliteTable, text, real, integer, index, uniqueIndex, primaryKey } from 'drizzle-orm/sqlite-core';
export const users = sqliteTable('users', { id: text('id').primaryKey(), googleSub: text('google_sub'), email: text('email').notNull(), displayName: text('display_name').notNull(), passwordHash: text('password_hash').notNull(), passwordSalt: text('password_salt').notNull(), passwordIterations: integer('password_iterations').notNull(), createdAt: text('created_at').notNull() }, t => [uniqueIndex('idx_users_email').on(t.email), uniqueIndex('idx_users_google_sub').on(t.googleSub)]);
export const sessions = sqliteTable('sessions', { tokenHash: text('token_hash').primaryKey(), userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }), expiresAt: text('expires_at').notNull(), createdAt: text('created_at').notNull() }, t => [index('idx_sessions_user').on(t.userId), index('idx_sessions_expires').on(t.expiresAt)]);
export const authAttempts = sqliteTable('auth_attempts', { attemptKey: text('attempt_key').primaryKey(), attempts: integer('attempts').notNull(), windowStartedAt: text('window_started_at').notNull(), lastAttemptAt: text('last_attempt_at').notNull() });
export const trips = sqliteTable('trips', { id: text('id').primaryKey(), userId: text('user_id').notNull(), title: text('title').notNull(), country: text('country').notNull(), city: text('city').notNull(), startDate: text('start_date').notNull(), endDate: text('end_date').notNull(), description: text('description').notNull().default(''), createdAt: text('created_at').notNull() }, t => [index('idx_trips_user').on(t.userId)]);
export const places = sqliteTable('places', { id: text('id').primaryKey(), tripId: text('trip_id').notNull().references(() => trips.id, { onDelete: 'cascade' }), name: text('name').notNull(), country: text('country').notNull(), city: text('city').notNull(), lat: real('lat').notNull(), lng: real('lng').notNull(), date: text('date').notNull() }, t => [index('idx_places_trip').on(t.tripId)]);
export const standalonePlaces = sqliteTable('standalone_places', {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    country: text('country').notNull(),
    city: text('city').notNull(),
    lat: real('lat').notNull(),
    lng: real('lng').notNull(),
    date: text('date').notNull(),
}, t => [index('idx_standalone_places_user').on(t.userId)]);
export const diaries = sqliteTable('diaries', { stopId: text('stop_id').references(() => itinerary.id, { onDelete: 'set null' }), id: text('id').primaryKey(), tripId: text('trip_id').notNull().references(() => trips.id, { onDelete: 'cascade' }), date: text('date').notNull(), mood: text('mood').notNull(), title: text('title').notNull(), body: text('body').notNull() }, t => [index('idx_diaries_trip').on(t.tripId)]);
export const itinerary = sqliteTable('itinerary', { id: text('id').primaryKey(), tripId: text('trip_id').notNull().references(() => trips.id, { onDelete: 'cascade' }), date: text('date').notNull(), time: text('time').notNull().default(''), category: text('category').notNull(), title: text('title').notNull(), note: text('note').notNull().default(''), cost: real('cost').notNull().default(0), lat: real('lat'), lng: real('lng'), transportMode: text('transport_mode').notNull().default(''), transportMinutes: integer('transport_minutes'), address: text('address').notNull().default(''), transportPlan: text('transport_plan').notNull().default(''), sortOrder: integer('sort_order') }, t => [index('idx_itinerary_trip').on(t.tripId)]);
export const tasks = sqliteTable('tasks', { id: text('id').primaryKey(), tripId: text('trip_id').notNull().references(() => trips.id, { onDelete: 'cascade' }), title: text('title').notNull(), done: integer('done').notNull().default(0) }, t => [index('idx_tasks_trip').on(t.tripId)]);
export const photos = sqliteTable('photos', { stopId: text('stop_id').references(() => itinerary.id, { onDelete: 'set null' }), id: text('id').primaryKey(), tripId: text('trip_id').notNull().references(() => trips.id, { onDelete: 'cascade' }), objectKey: text('object_key').notNull(), filename: text('filename').notNull(), contentType: text('content_type').notNull(), size: integer('size').notNull(), date: text('date').notNull(), city: text('city').notNull(), country: text('country').notNull().default(''), region: text('region').notNull().default(''), lat: real('lat'), lng: real('lng'), source: text('source').notNull(), caption: text('caption').notNull().default('') }, t => [index('idx_photos_trip').on(t.tripId)]);

export const passwordResets = sqliteTable('password_resets', {
    userId: text('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: integer('expires_at').notNull(),
    requestedAt: integer('requested_at').notNull(),
});

export const writeLimits = sqliteTable('write_limits', {
    scope: text('scope').primaryKey(),
    expires: integer('expires').notNull(),
    count: integer('count').notNull(),
    token: text('token'),
}, t => [index('idx_write_expiry').on(t.expires)]);

export const backupRestores = sqliteTable('backup_restores', {
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    digest: text('digest').notNull(),
}, t => [primaryKey({ columns: [t.userId, t.digest] })]);
