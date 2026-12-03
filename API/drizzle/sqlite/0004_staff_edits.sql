ALTER TABLE `hunts` ADD `origin` text DEFAULT 'import' NOT NULL;--> statement-breakpoint
ALTER TABLE `hunts` ADD `version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `hunts` ADD `edited_at` text;--> statement-breakpoint
ALTER TABLE `hunts` ADD `edited_by` text;--> statement-breakpoint
ALTER TABLE `hunts` ADD `imported_json` text;--> statement-breakpoint
ALTER TABLE `public_lands` ADD `version` integer DEFAULT 1 NOT NULL;