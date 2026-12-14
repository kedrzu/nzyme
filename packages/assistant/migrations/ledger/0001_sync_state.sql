CREATE TABLE `sync_state` (
	`source` text NOT NULL,
	`key` text NOT NULL,
	`value` text NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`source`, `key`)
);
