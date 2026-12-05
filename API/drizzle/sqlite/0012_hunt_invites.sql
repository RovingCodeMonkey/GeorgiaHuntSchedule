CREATE TABLE `hunt_invites` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`hunt_id` integer NOT NULL,
	`from_user_id` text NOT NULL,
	`to_user_id` text NOT NULL,
	`from_date` text,
	`to_date` text,
	`note` text DEFAULT '' NOT NULL,
	`status` text NOT NULL,
	`created_at` text NOT NULL,
	`responded_at` text,
	FOREIGN KEY (`hunt_id`) REFERENCES `hunts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`from_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`to_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `hunt_invites_pending_idx` ON `hunt_invites` (`hunt_id`,`from_user_id`,`to_user_id`) WHERE "hunt_invites"."status" = 'pending';--> statement-breakpoint
CREATE INDEX `hunt_invites_to_idx` ON `hunt_invites` (`to_user_id`,`status`);--> statement-breakpoint
CREATE INDEX `hunt_invites_from_idx` ON `hunt_invites` (`from_user_id`);