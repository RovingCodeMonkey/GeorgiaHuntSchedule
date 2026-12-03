CREATE INDEX `hunts_dates_idx` ON `hunts` (`start_date`,`end_date`);--> statement-breakpoint
CREATE INDEX `hunts_location_name_idx` ON `hunts` (`location_name`);