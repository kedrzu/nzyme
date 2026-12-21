CREATE TABLE `deferrals` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`item_id` integer NOT NULL,
	`until` integer NOT NULL,
	`note` text,
	`created_at` integer NOT NULL,
	`done_at` integer,
	`result` text,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `deferrals_open` ON `deferrals` (`item_id`) WHERE "deferrals"."done_at" is null;--> statement-breakpoint
CREATE INDEX `deferrals_until` ON `deferrals` (`done_at`,`until`);