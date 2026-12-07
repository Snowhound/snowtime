// The Events popover (prototypes/calendar-hiding.html), in the calendar's toolbar and the list's
// header: which calendar events the Timer page shows. Its switches are user settings, saved at
// once like the View popover's. The button names how many of the week's events they leave out,
// so a filter isn't forgotten.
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
import { Tooltip, TooltipContent, TooltipTrigger } from '~/components/ui/tooltip'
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

export function EventsPopover(props: {
  settings: Settings
  // The week's events the switches leave out.
  leftOut: number
  // What the user hid this week: occurrences, and series.
  hidden: { events: number; series: number }
  // In the Timer page's header: as tall as its buttons, and with Compact buttons only the icon
  // and the count, named by a tooltip.
  header?: { compact: boolean }
  onError: (error: unknown) => void
}) {
  const save = useUpdateSettings()

  function update(patch: UpdateSettingsInput) {
    save.mutate(patch, { onError: props.onError })
  }
  function label() {
    return props.leftOut ? m.events_button_label({ count: props.leftOut }) : m.events_button()
  }
  function off() {
    return !props.settings.showCalendarEvents
  }

  return (
    <Popover placement="bottom-end">
      {/* The tooltip's trigger renders the popover's, so one button has both. */}
      <Tooltip disabled={!props.header?.compact}>
        <TooltipTrigger
          as={(tooltipProps: object) => (
            <PopoverTrigger
              as={Button<'button'>}
              variant="outline"
              size={props.header ? 'default' : 'sm'}
              class={cn(props.header && 'h-9 px-3', props.header?.compact && 'px-2.5')}
              aria-label={label()}
              {...tooltipProps}
            >
              <ListFilterIcon aria-hidden="true" />
              {/* In the calendar's toolbar below 640 px, and in the header with Compact buttons,
                  the icon and the count, which the label names. */}
              <Show when={!props.header?.compact}>
                <span class={cn(!props.header && 'max-sm:hidden')}>{m.events_button()}</span>
              </Show>
              <Show when={props.leftOut}>
                <span class="text-muted-foreground tabular-nums">
                  <Show when={!props.header?.compact} fallback={props.leftOut}>
                    <span class={cn(!props.header && 'max-sm:hidden')}>
                      {m.events_not_shown({ count: props.leftOut })}
                    </span>
                    <Show when={!props.header}>
                      <span class="sm:hidden">{props.leftOut}</span>
                    </Show>
                  </Show>
                </span>
              </Show>
            </PopoverTrigger>
          )}
        />
        <TooltipContent>{label()}</TooltipContent>
      </Tooltip>
      <PopoverContent class="grid w-80 gap-4" aria-labelledby="events-title">
        <h2 id="events-title" class="leading-none font-medium">
          {m.events_title()}
        </h2>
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
