CREATE TABLE `item_matters` (
	`item_id` integer NOT NULL,
	`matter` text NOT NULL,
	`linked_at` integer NOT NULL,
	PRIMARY KEY(`item_id`, `matter`),
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `item_matters_matter` ON `item_matters` (`matter`);--> statement-breakpoint
CREATE TABLE `items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`source` text NOT NULL,
	`source_id` text NOT NULL,
	`place` text NOT NULL,
	`place_name` text NOT NULL,
	`thread` text,
	`author` text,
	`title` text NOT NULL,
	`link` text,
	`happened_at` integer NOT NULL,
	`synced_at` integer NOT NULL,
	`processed_at` integer,
	`outcome` text,
	`outcome_link` text,
	`told_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `items_source_id` ON `items` (`source`,`source_id`);--> statement-breakpoint
CREATE INDEX `items_place` ON `items` (`source`,`place`,`thread`,`happened_at`);--> statement-breakpoint
CREATE INDEX `items_state` ON `items` (`processed_at`,`told_at`);