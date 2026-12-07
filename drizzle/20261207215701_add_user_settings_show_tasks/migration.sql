-- Whether the Timer page shows tasks with a time from the user's calendar (the Tasks switch,
-- task 097.08). Off by default: tasks are planned work, not meetings to log.
ALTER TABLE user_settings ADD COLUMN show_tasks integer DEFAULT 0 NOT NULL
  CONSTRAINT user_settings_show_tasks CHECK (show_tasks IN (0, 1));
