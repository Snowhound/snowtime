-- Which calendar events the Timer page shows (the Events popover, task 097.07): any at all,
-- those without guests, declined ones, and the ones the user hid.
ALTER TABLE user_settings ADD COLUMN show_calendar_events integer DEFAULT 1 NOT NULL
  CONSTRAINT user_settings_show_calendar_events CHECK (show_calendar_events IN (0, 1));
--> statement-breakpoint
ALTER TABLE user_settings ADD COLUMN show_events_without_guests integer DEFAULT 1 NOT NULL
  CONSTRAINT user_settings_show_events_without_guests CHECK (show_events_without_guests IN (0, 1));
--> statement-breakpoint
ALTER TABLE user_settings ADD COLUMN show_declined_events integer DEFAULT 0 NOT NULL
  CONSTRAINT user_settings_show_declined_events CHECK (show_declined_events IN (0, 1));
--> statement-breakpoint
ALTER TABLE user_settings ADD COLUMN show_hidden_events integer DEFAULT 0 NOT NULL
  CONSTRAINT user_settings_show_hidden_events CHECK (show_hidden_events IN (0, 1));
