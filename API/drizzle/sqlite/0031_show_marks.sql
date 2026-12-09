ALTER TABLE `user_settings` ADD `show_marks` text;--> statement-breakpoint
UPDATE `user_settings` SET `show_marks` = CASE `hunt_filter`
  WHEN 'interested' THEN '["interested"]'
  WHEN 'going' THEN '["going"]'
  WHEN 'both' THEN '["interested","going"]'
  ELSE NULL
END;