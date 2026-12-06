CREATE TABLE `source_checks` (
	`source_key` text PRIMARY KEY NOT NULL,
	`probes_json` text DEFAULT '{}' NOT NULL,
	`checked_at` text NOT NULL,
	`changed_at` text,
	`last_ok_at` text,
	`failures` integer DEFAULT 0 NOT NULL,
	`last_error` text,
	`note` text,
	`next_check_at` text NOT NULL
);
