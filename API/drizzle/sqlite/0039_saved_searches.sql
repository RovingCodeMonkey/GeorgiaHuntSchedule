CREATE TABLE `saved_searches` (
	`user_id` text NOT NULL,
	`page` text NOT NULL,
	`search` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`user_id`, `page`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `user_settings` ADD `remember_search` integer DEFAULT true NOT NULL;