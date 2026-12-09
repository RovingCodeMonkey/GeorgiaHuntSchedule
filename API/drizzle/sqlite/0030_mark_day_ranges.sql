CREATE TABLE `hunt_invite_days` (
	`invite_id` integer NOT NULL,
	`from_date` text NOT NULL,
	`to_date` text NOT NULL,
	PRIMARY KEY(`invite_id`, `from_date`),
	FOREIGN KEY (`invite_id`) REFERENCES `hunt_invites`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `hunt_mark_days` (
	`user_id` text NOT NULL,
	`hunt_id` integer NOT NULL,
	`from_date` text NOT NULL,
	`to_date` text NOT NULL,
	PRIMARY KEY(`user_id`, `hunt_id`, `from_date`),
	FOREIGN KEY (`user_id`,`hunt_id`) REFERENCES `hunt_marks`(`user_id`,`hunt_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `hunt_mark_days` (`user_id`, `hunt_id`, `from_date`, `to_date`)
	SELECT `user_id`, `hunt_id`, `from_date`, `to_date` FROM `hunt_marks`
	WHERE `from_date` IS NOT NULL AND `to_date` IS NOT NULL AND `from_date` <= `to_date`;--> statement-breakpoint
INSERT INTO `hunt_invite_days` (`invite_id`, `from_date`, `to_date`)
	SELECT `id`, `from_date`, `to_date` FROM `hunt_invites`
	WHERE `from_date` IS NOT NULL AND `to_date` IS NOT NULL AND `from_date` <= `to_date`;--> statement-breakpoint
ALTER TABLE `hunt_invites` DROP COLUMN `from_date`;--> statement-breakpoint
ALTER TABLE `hunt_invites` DROP COLUMN `to_date`;--> statement-breakpoint
ALTER TABLE `hunt_marks` DROP COLUMN `from_date`;--> statement-breakpoint
ALTER TABLE `hunt_marks` DROP COLUMN `to_date`;