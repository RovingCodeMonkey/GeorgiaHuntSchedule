ALTER TABLE `hunts` ADD `pending_import_json` text;--> statement-breakpoint
ALTER TABLE `hunts` ADD `pending_import_id` integer REFERENCES imports(id);--> statement-breakpoint
ALTER TABLE `hunts` ADD `pending_dismissed_json` text;--> statement-breakpoint
ALTER TABLE `imports` ADD `rows_updated` integer DEFAULT 0 NOT NULL;