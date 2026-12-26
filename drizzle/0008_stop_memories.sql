ALTER TABLE `diaries` ADD `stop_id` text REFERENCES itinerary(id) ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE `photos` ADD `stop_id` text REFERENCES itinerary(id) ON DELETE SET NULL;