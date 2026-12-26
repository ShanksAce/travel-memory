CREATE TABLE `write_limits` (
	`scope` text PRIMARY KEY NOT NULL,
	`expires` integer NOT NULL,
	`count` integer NOT NULL,
	`token` text
);
--> statement-breakpoint
CREATE INDEX `idx_write_expiry` ON `write_limits` (`expires`);