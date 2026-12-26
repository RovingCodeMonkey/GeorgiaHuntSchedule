ALTER TABLE `trip_members` ADD `seen_rev` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `trip_members` ADD `last_online_at` text;--> statement-breakpoint
ALTER TABLE `trip_members` ADD `muted` integer DEFAULT false NOT NULL;
