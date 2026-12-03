-- Spatial index for public land geometries (SQLite R*Tree, built into better-sqlite3).
-- Each row is a geometry's bounding box; id = public_land_geometries.id.
-- Triggers keep it in sync, including deletes cascaded from public_lands.
CREATE VIRTUAL TABLE `public_land_geometry_rtree` USING rtree(`id`, `min_lon`, `max_lon`, `min_lat`, `max_lat`);
--> statement-breakpoint
CREATE TRIGGER `public_land_geometries_rtree_insert` AFTER INSERT ON `public_land_geometries`
BEGIN
  INSERT INTO `public_land_geometry_rtree` (`id`, `min_lon`, `max_lon`, `min_lat`, `max_lat`)
  VALUES (NEW.`id`, NEW.`min_lon`, NEW.`max_lon`, NEW.`min_lat`, NEW.`max_lat`);
END;
--> statement-breakpoint
CREATE TRIGGER `public_land_geometries_rtree_update` AFTER UPDATE ON `public_land_geometries`
BEGIN
  UPDATE `public_land_geometry_rtree`
  SET `id` = NEW.`id`, `min_lon` = NEW.`min_lon`, `max_lon` = NEW.`max_lon`, `min_lat` = NEW.`min_lat`, `max_lat` = NEW.`max_lat`
  WHERE `id` = OLD.`id`;
END;
--> statement-breakpoint
CREATE TRIGGER `public_land_geometries_rtree_delete` AFTER DELETE ON `public_land_geometries`
BEGIN
  DELETE FROM `public_land_geometry_rtree` WHERE `id` = OLD.`id`;
END;
