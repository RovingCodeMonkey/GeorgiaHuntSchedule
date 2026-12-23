-- One random token that changes with every write to a table the public pages read (the lists are in
-- src/infra/db/sqlite/data-version.ts). A migration that rebuilds one of these tables drops its triggers: create
-- them again in it.
CREATE TABLE `data_version` (
	`id` integer PRIMARY KEY NOT NULL,
	`token` text NOT NULL
);
--> statement-breakpoint
INSERT INTO `data_version` (`id`, `token`) VALUES (1, lower(hex(randomblob(8))));
--> statement-breakpoint
CREATE TRIGGER `data_version_animals_insert` AFTER INSERT ON `animals`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_animals_update` AFTER UPDATE ON `animals`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_animals_delete` AFTER DELETE ON `animals`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_booklet_excerpts_insert` AFTER INSERT ON `booklet_excerpts`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_booklet_excerpts_update` AFTER UPDATE ON `booklet_excerpts`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_booklet_excerpts_delete` AFTER DELETE ON `booklet_excerpts`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_booklet_links_insert` AFTER INSERT ON `booklet_links`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_booklet_links_update` AFTER UPDATE ON `booklet_links`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_booklet_links_delete` AFTER DELETE ON `booklet_links`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_booklet_sources_insert` AFTER INSERT ON `booklet_sources`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_booklet_sources_update` AFTER UPDATE ON `booklet_sources`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_booklet_sources_delete` AFTER DELETE ON `booklet_sources`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_corps_projects_insert` AFTER INSERT ON `corps_projects`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_corps_projects_update` AFTER UPDATE ON `corps_projects`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_corps_projects_delete` AFTER DELETE ON `corps_projects`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_counties_insert` AFTER INSERT ON `counties`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_counties_update` AFTER UPDATE ON `counties`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_counties_delete` AFTER DELETE ON `counties`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_county_antlers_insert` AFTER INSERT ON `county_antlers`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_county_antlers_update` AFTER UPDATE ON `county_antlers`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_county_antlers_delete` AFTER DELETE ON `county_antlers`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_county_areas_insert` AFTER INSERT ON `county_areas`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_county_areas_update` AFTER UPDATE ON `county_areas`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_county_areas_delete` AFTER DELETE ON `county_areas`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_county_harvest_insert` AFTER INSERT ON `county_harvest`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_county_harvest_update` AFTER UPDATE ON `county_harvest`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_county_harvest_delete` AFTER DELETE ON `county_harvest`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_county_notices_insert` AFTER INSERT ON `county_notices`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_county_notices_update` AFTER UPDATE ON `county_notices`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_county_notices_delete` AFTER DELETE ON `county_notices`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_county_regions_insert` AFTER INSERT ON `county_regions`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_county_regions_update` AFTER UPDATE ON `county_regions`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_county_regions_delete` AFTER DELETE ON `county_regions`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_county_rut_insert` AFTER INSERT ON `county_rut`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_county_rut_update` AFTER UPDATE ON `county_rut`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_county_rut_delete` AFTER DELETE ON `county_rut`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_deer_registry_insert` AFTER INSERT ON `deer_registry`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_deer_registry_update` AFTER UPDATE ON `deer_registry`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_deer_registry_delete` AFTER DELETE ON `deer_registry`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_harvest_sources_insert` AFTER INSERT ON `harvest_sources`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_harvest_sources_update` AFTER UPDATE ON `harvest_sources`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_harvest_sources_delete` AFTER DELETE ON `harvest_sources`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_harvest_stat_hunts_insert` AFTER INSERT ON `harvest_stat_hunts`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_harvest_stat_hunts_update` AFTER UPDATE ON `harvest_stat_hunts`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_harvest_stat_hunts_delete` AFTER DELETE ON `harvest_stat_hunts`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_harvest_stats_insert` AFTER INSERT ON `harvest_stats`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_harvest_stats_update` AFTER UPDATE ON `harvest_stats`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_harvest_stats_delete` AFTER DELETE ON `harvest_stats`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_hunt_counties_insert` AFTER INSERT ON `hunt_counties`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_hunt_counties_update` AFTER UPDATE ON `hunt_counties`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_hunt_counties_delete` AFTER DELETE ON `hunt_counties`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_hunt_harvest_history_insert` AFTER INSERT ON `hunt_harvest_history`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_hunt_harvest_history_update` AFTER UPDATE ON `hunt_harvest_history`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_hunt_harvest_history_delete` AFTER DELETE ON `hunt_harvest_history`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_hunt_hog_sources_insert` AFTER INSERT ON `hunt_hog_sources`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_hunt_hog_sources_update` AFTER UPDATE ON `hunt_hog_sources`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_hunt_hog_sources_delete` AFTER DELETE ON `hunt_hog_sources`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_hunt_specifications_insert` AFTER INSERT ON `hunt_specifications`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_hunt_specifications_update` AFTER UPDATE ON `hunt_specifications`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_hunt_specifications_delete` AFTER DELETE ON `hunt_specifications`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_hunts_insert` AFTER INSERT ON `hunts`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_hunts_update` AFTER UPDATE ON `hunts`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_hunts_delete` AFTER DELETE ON `hunts`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_imports_insert` AFTER INSERT ON `imports`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_imports_update` AFTER UPDATE ON `imports`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_imports_delete` AFTER DELETE ON `imports`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_land_antlers_insert` AFTER INSERT ON `land_antlers`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_land_antlers_update` AFTER UPDATE ON `land_antlers`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_land_antlers_delete` AFTER DELETE ON `land_antlers`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_land_ecoregions_insert` AFTER INSERT ON `land_ecoregions`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_land_ecoregions_update` AFTER UPDATE ON `land_ecoregions`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_land_ecoregions_delete` AFTER DELETE ON `land_ecoregions`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_land_feral_hogs_insert` AFTER INSERT ON `land_feral_hogs`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_land_feral_hogs_update` AFTER UPDATE ON `land_feral_hogs`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_land_feral_hogs_delete` AFTER DELETE ON `land_feral_hogs`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_land_harvest_insert` AFTER INSERT ON `land_harvest`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_land_harvest_update` AFTER UPDATE ON `land_harvest`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_land_harvest_delete` AFTER DELETE ON `land_harvest`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_mast_ratings_insert` AFTER INSERT ON `mast_ratings`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_mast_ratings_update` AFTER UPDATE ON `mast_ratings`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_mast_ratings_delete` AFTER DELETE ON `mast_ratings`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_mast_route_lands_insert` AFTER INSERT ON `mast_route_lands`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_mast_route_lands_update` AFTER UPDATE ON `mast_route_lands`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_mast_route_lands_delete` AFTER DELETE ON `mast_route_lands`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_public_land_amenities_insert` AFTER INSERT ON `public_land_amenities`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_public_land_amenities_update` AFTER UPDATE ON `public_land_amenities`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_public_land_amenities_delete` AFTER DELETE ON `public_land_amenities`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_public_land_animals_insert` AFTER INSERT ON `public_land_animals`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_public_land_animals_update` AFTER UPDATE ON `public_land_animals`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_public_land_animals_delete` AFTER DELETE ON `public_land_animals`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_public_land_antlers_insert` AFTER INSERT ON `public_land_antlers`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_public_land_antlers_update` AFTER UPDATE ON `public_land_antlers`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_public_land_antlers_delete` AFTER DELETE ON `public_land_antlers`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_public_land_areas_insert` AFTER INSERT ON `public_land_areas`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_public_land_areas_update` AFTER UPDATE ON `public_land_areas`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_public_land_areas_delete` AFTER DELETE ON `public_land_areas`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_public_land_changes_insert` AFTER INSERT ON `public_land_changes`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_public_land_changes_update` AFTER UPDATE ON `public_land_changes`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_public_land_changes_delete` AFTER DELETE ON `public_land_changes`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_public_land_counties_insert` AFTER INSERT ON `public_land_counties`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_public_land_counties_update` AFTER UPDATE ON `public_land_counties`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_public_land_counties_delete` AFTER DELETE ON `public_land_counties`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_public_land_dnr_info_insert` AFTER INSERT ON `public_land_dnr_info`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_public_land_dnr_info_update` AFTER UPDATE ON `public_land_dnr_info`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_public_land_dnr_info_delete` AFTER DELETE ON `public_land_dnr_info`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_public_land_geometries_insert` AFTER INSERT ON `public_land_geometries`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_public_land_geometries_update` AFTER UPDATE ON `public_land_geometries`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_public_land_geometries_delete` AFTER DELETE ON `public_land_geometries`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_public_land_outlines_insert` AFTER INSERT ON `public_land_outlines`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_public_land_outlines_update` AFTER UPDATE ON `public_land_outlines`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_public_land_outlines_delete` AFTER DELETE ON `public_land_outlines`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_public_land_zones_insert` AFTER INSERT ON `public_land_zones`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_public_land_zones_update` AFTER UPDATE ON `public_land_zones`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_public_land_zones_delete` AFTER DELETE ON `public_land_zones`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_public_lands_insert` AFTER INSERT ON `public_lands`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_public_lands_update` AFTER UPDATE ON `public_lands`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_public_lands_delete` AFTER DELETE ON `public_lands`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_region_harvest_insert` AFTER INSERT ON `region_harvest`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_region_harvest_update` AFTER UPDATE ON `region_harvest`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_region_harvest_delete` AFTER DELETE ON `region_harvest`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_rut_sources_insert` AFTER INSERT ON `rut_sources`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_rut_sources_update` AFTER UPDATE ON `rut_sources`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_rut_sources_delete` AFTER DELETE ON `rut_sources`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_specifications_insert` AFTER INSERT ON `specifications`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_specifications_update` AFTER UPDATE ON `specifications`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_specifications_delete` AFTER DELETE ON `specifications`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_turkey_broods_insert` AFTER INSERT ON `turkey_broods`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_turkey_broods_update` AFTER UPDATE ON `turkey_broods`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_turkey_broods_delete` AFTER DELETE ON `turkey_broods`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_weapon_types_insert` AFTER INSERT ON `weapon_types`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_weapon_types_update` AFTER UPDATE ON `weapon_types`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_weapon_types_delete` AFTER DELETE ON `weapon_types`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_zone_map_counties_insert` AFTER INSERT ON `zone_map_counties`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_zone_map_counties_update` AFTER UPDATE ON `zone_map_counties`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_zone_map_counties_delete` AFTER DELETE ON `zone_map_counties`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_zone_map_zones_insert` AFTER INSERT ON `zone_map_zones`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_zone_map_zones_update` AFTER UPDATE ON `zone_map_zones`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_zone_map_zones_delete` AFTER DELETE ON `zone_map_zones`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_zone_maps_insert` AFTER INSERT ON `zone_maps`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_zone_maps_update` AFTER UPDATE ON `zone_maps`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_zone_maps_delete` AFTER DELETE ON `zone_maps`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_zones_insert` AFTER INSERT ON `zones`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_zones_update` AFTER UPDATE ON `zones`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
--> statement-breakpoint
CREATE TRIGGER `data_version_zones_delete` AFTER DELETE ON `zones`
BEGIN
  UPDATE `data_version` SET `token` = lower(hex(randomblob(8)));
END;
