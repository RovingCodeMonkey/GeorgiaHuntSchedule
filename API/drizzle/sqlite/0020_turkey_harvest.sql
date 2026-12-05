CREATE TABLE `county_regions` (
	`county_id` integer NOT NULL,
	`kind` text NOT NULL,
	`region` text NOT NULL,
	PRIMARY KEY(`county_id`, `kind`),
	FOREIGN KEY (`county_id`) REFERENCES `counties`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `turkey_broods` (
	`source_id` integer NOT NULL,
	`region` text NOT NULL,
	`survey_year` integer NOT NULL,
	`hens` integer NOT NULL,
	`poults` integer NOT NULL,
	PRIMARY KEY(`source_id`, `region`, `survey_year`),
	FOREIGN KEY (`source_id`) REFERENCES `harvest_sources`(`id`) ON UPDATE no action ON DELETE cascade
);
