CREATE TABLE `booklet_pages` (
	`season_start_year` integer NOT NULL,
	`page` integer NOT NULL,
	`sha256` text NOT NULL,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`bytes` integer NOT NULL,
	PRIMARY KEY(`season_start_year`, `page`)
);
