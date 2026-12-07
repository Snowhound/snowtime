-- Hidden calendar events (task 097.06). Additive: one new table. A row is a key the user hid,
-- an occurrence's or a series', as the provider's adapter builds it; a series key hides its
-- meetings to come too. Per user, not per organization, and it stores no event. Showing the
-- event again deletes the row, so the table is insert-and-delete: no updated_* or sys_deleted.
-- Disconnecting a calendar keeps the rows, as entries keep their keys.
CREATE TABLE calendar_hidden_event (
  id text PRIMARY KEY NOT NULL,
  user_id text NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  event_key text NOT NULL,
  created_at integer NOT NULL DEFAULT (CAST(ROUND(unixepoch('subsec') * 1000) AS INTEGER)),
  created_by text NOT NULL REFERENCES user(id)
);
--> statement-breakpoint
CREATE UNIQUE INDEX calendar_hidden_event_user_id_event_key_unique ON calendar_hidden_event (user_id, event_key);
