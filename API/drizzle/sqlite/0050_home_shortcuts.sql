CREATE TABLE `home_shortcuts` (
	`user_id` text PRIMARY KEY NOT NULL,
	`token_hash` text NOT NULL,
	`created_at` text NOT NULL,
	`last_used_at` text,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `home_shortcuts_token_idx` ON `home_shortcuts` (`token_hash`);--> statement-breakpoint
ALTER TABLE `trip_due` ADD `phone_home_at` text;--> statement-breakpoint
ALTER TABLE `trip_events` ADD `by_phone` integer DEFAULT false NOT NULL;