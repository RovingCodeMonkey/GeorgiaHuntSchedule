CREATE TABLE `public_land_outlines` (
	`public_land_id` integer PRIMARY KEY NOT NULL,
	`source` text NOT NULL,
	`source_name` text NOT NULL,
	`basis` text NOT NULL,
	`parent` text,
	`geojson` text NOT NULL,
	`hidden_by_staff` integer DEFAULT false NOT NULL,
	`hidden_at` text,
	FOREIGN KEY (`public_land_id`) REFERENCES `public_lands`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `seed_files` (
	`key` text PRIMARY KEY NOT NULL,
	`sha256` text NOT NULL,
	`loaded_at` text NOT NULL
);
