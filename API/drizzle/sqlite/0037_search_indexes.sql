CREATE INDEX `friendships_requested_status_idx` ON `friendships` (`requested_by`,`status`);--> statement-breakpoint
CREATE INDEX `hunt_counties_county_hunt_idx` ON `hunt_counties` (`county_id`,`hunt_id`);--> statement-breakpoint
CREATE INDEX `hunt_specifications_spec_hunt_idx` ON `hunt_specifications` (`specification_id`,`hunt_id`);--> statement-breakpoint
CREATE INDEX `hunts_season_animal_origin_idx` ON `hunts` (`season_start_year`,`animal_id`,`origin`);--> statement-breakpoint
CREATE INDEX `hunts_import_idx` ON `hunts` (`import_id`);--> statement-breakpoint
CREATE INDEX `public_land_counties_county_idx` ON `public_land_counties` (`county_id`);--> statement-breakpoint
CREATE INDEX `audit_log_actor_idx` ON `audit_log` (`actor_user_id`);