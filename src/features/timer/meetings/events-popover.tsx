// The Events popover (prototypes/calendar-hiding.html), in the calendar's toolbar: which calendar
// events the Timer page shows. Its switches are user settings, saved at once like the View
// popover's, which shows the same switches in List view (EventFilterFields). The button names
// how many of the week's events they leave out, so a filter isn't forgotten.
import { Link } from '@tanstack/solid-router'
import ListFilterIcon from 'lucide-solid/icons/list-filter'
import { Show } from 'solid-js'
import { Button, buttonVariants } from '~/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '~/components/ui/popover'
import { Separator } from '~/components/ui/separator'
import {
  Switch,
  SwitchControl,
  SwitchDescription,
  SwitchLabel,
  SwitchThumb,
} from '~/components/ui/switch'
import { type Settings, useUpdateSettings } from '~/lib/queries/settings'
import { cn } from '~/lib/utils'
import { m } from '~/paraglide/messages.js'
import { getLocale } from '~/paraglide/runtime.js'
import type { UpdateSettingsInput } from '~/server/settings/settings.schemas'

function hiddenHint(hidden: { events: number; series: number }) {
  const parts: string[] = []
  if (hidden.events) parts.push(m.events_hidden_meetings({ count: hidden.events }))
  if (hidden.series) parts.push(m.events_hidden_series({ count: hidden.series }))
  if (!parts.length) return m.events_hidden_none()
  const list = new Intl.ListFormat(getLocale(), { type: 'conjunction' }).format(parts)
  return m.events_hidden_hint({ list })
}

// The five switches, with their hints.
export function EventFilterFields(props: {
  settings: Settings
  // What the user hid this week: occurrences, and series.
  hidden: { events: number; series: number }
  onError: (error: unknown) => void
}) {
  const save = useUpdateSettings()

  function update(patch: UpdateSettingsInput) {
    save.mutate(patch, { onError: props.onError })
  }
  function off() {
    return !props.settings.showCalendarEvents
  }

  return (
    <>
      <Switch
        class="flex items-center justify-between gap-4"
        checked={props.settings.showCalendarEvents}
        onChange={(showCalendarEvents) => update({ showCalendarEvents })}
      >
        <SwitchLabel>{m.events_show()}</SwitchLabel>
        <SwitchControl>
          <SwitchThumb />
        </SwitchControl>
      </Switch>
      <Switch
        class="flex items-center justify-between gap-4"
        checked={props.settings.showEventsWithoutGuests}
        disabled={off()}
        onChange={(showEventsWithoutGuests) => update({ showEventsWithoutGuests })}
      >
        <div class="grid gap-1">
          <SwitchLabel>{m.events_without_guests()}</SwitchLabel>
          <SwitchDescription class="text-muted-foreground max-w-56 text-xs">
            {m.events_without_guests_hint()}
          </SwitchDescription>
        </div>
        <SwitchControl>
          <SwitchThumb />
        </SwitchControl>
      </Switch>
      <Switch
        class="flex items-center justify-between gap-4"
        checked={props.settings.showTasks}
        disabled={off()}
        onChange={(showTasks) => update({ showTasks })}
      >
        <div class="grid gap-1">
          <SwitchLabel>{m.events_tasks()}</SwitchLabel>
          <SwitchDescription class="text-muted-foreground max-w-56 text-xs">
            {m.events_tasks_hint()}
          </SwitchDescription>
        </div>
        <SwitchControl>
          <SwitchThumb />
        </SwitchControl>
      </Switch>
      <Switch
        class="flex items-center justify-between gap-4"
        checked={props.settings.showDeclinedEvents}
        disabled={off()}
        onChange={(showDeclinedEvents) => update({ showDeclinedEvents })}
      >
        <SwitchLabel>{m.events_declined()}</SwitchLabel>
        <SwitchControl>
          <SwitchThumb />
        </SwitchControl>
      </Switch>
      <Switch
        class="flex items-center justify-between gap-4"
        checked={props.settings.showHiddenEvents}
        disabled={off()}
        onChange={(showHiddenEvents) => update({ showHiddenEvents })}
      >
        <div class="grid gap-1">
          <SwitchLabel>{m.events_hidden()}</SwitchLabel>
          <SwitchDescription class="text-muted-foreground max-w-56 text-xs">
            {hiddenHint(props.hidden)}
          </SwitchDescription>
        </div>
        <SwitchControl>
          <SwitchThumb />
        </SwitchControl>
      </Switch>
    </>
  )
}

export function EventsPopover(props: {
  settings: Settings
  // The week's events the switches leave out.
  leftOut: number
  hidden: { events: number; series: number }
  onError: (error: unknown) => void
}) {
  function label() {
    return props.leftOut ? m.events_button_label({ count: props.leftOut }) : m.events_button()
  }

  return (
    <Popover placement="bottom-end">
      <PopoverTrigger as={Button<'button'>} variant="outline" size="sm" aria-label={label()}>
        <ListFilterIcon aria-hidden="true" />
        {/* Below 640 px, the icon and the count, which the label names. */}
        <span class="max-sm:hidden">{m.events_button()}</span>
        <Show when={props.leftOut}>
          <span class="text-muted-foreground tabular-nums">
            <span class="max-sm:hidden">{m.events_not_shown({ count: props.leftOut })}</span>
            <span class="sm:hidden">{props.leftOut}</span>
          </span>
        </Show>
      </PopoverTrigger>
      <PopoverContent class="grid w-80 gap-4" aria-labelledby="events-title">
        <h2 id="events-title" class="leading-none font-medium">
          {m.events_title()}
        </h2>
        <EventFilterFields
          settings={props.settings}
          hidden={props.hidden}
          onError={props.onError}
        />
        <Separator />
        <Link
          from="/$org"
          to="/$org/settings"
          hash="calendars"
          class={cn(buttonVariants({ variant: 'link', size: 'sm' }), 'h-auto justify-start p-0')}
        >
          {m.events_settings_link()}
        </Link>
      </PopoverContent>
    </Popover>
  )
}
