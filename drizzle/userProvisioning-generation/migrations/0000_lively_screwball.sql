CREATE TABLE `handlers` (
	`id` int AUTO_INCREMENT NOT NULL,
	`name` varchar(128) NOT NULL,
	`email` varchar(320),
	`role` varchar(64),
	`aircallUserId` int,
	`active` boolean NOT NULL DEFAULT true,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `handlers_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `pre_authorizations` (
	`id` int AUTO_INCREMENT NOT NULL,
	`email` varchar(255) NOT NULL,
	`role` enum('admin','user') NOT NULL DEFAULT 'user',
	`handlerProfileId` int,
	`addedBy` varchar(255),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `pre_authorizations_id` PRIMARY KEY(`id`),
	CONSTRAINT `pre_authorizations_email_unique` UNIQUE(`email`)
);
