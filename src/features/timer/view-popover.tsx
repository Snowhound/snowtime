// The timer's View popover: the layout, whether the summary shows (in
// List view only), whether the header's buttons and the rows are compact, and whether the page
// is wide. In List view with a calendar connected, it also holds the Events popover's switches,
// and its button counts the week's events they leave out, since the list's header has no Events
// button (docs/architecture/calendar.md).
// They are user settings, saved through useUpdateSettings, so they change at once here and on
// the settings page. The theme is in the header's Appearance popover.
import { Link } from '@tanstack/solid-router'
import SettingsIcon from 'lucide-solid/icons/settings'
import { For, Show, createSignal } from 'solid-js'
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
import { ToggleGroup, ToggleGroupItem } from '~/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '~/components/ui/tooltip'
import { type Settings, useUpdateSettings } from '~/lib/queries/settings'
import { cn } from '~/lib/utils'
import { m } from '~/paraglide/messages.js'
import type { UpdateSettingsInput } from '~/server/settings/settings.schemas'
import { EventFilterFields } from './meetings/events-popover'

const LAYOUTS = [
  { value: 'bar', label: m.settings_layout_bar },
  { value: 'focus', label: m.settings_layout_focus },
  { value: 'table', label: m.settings_layout_table },
] as const

export function ViewPopover(props: {
  settings: Settings
  // The list's week: the events the switches leave out, and what the user hid.
  events?: { leftOut: number; hidden: { events: number; series: number } }
  onError: (error: unknown) => void
}) {
  const save = useUpdateSettings()
  const [open, setOpen] = createSignal(false)

  function update(patch: UpdateSettingsInput) {
    save.mutate(patch, { onError: props.onError })
  }
  function leftOut() {
    return props.events?.leftOut ?? 0
  }
  function label() {
    return leftOut() ? m.timer_view_settings_events({ count: leftOut() }) : m.timer_view_settings()
  }

  return (
    <Popover placement="bottom-end" open={open()} onOpenChange={setOpen}>
      {/* The tooltip's trigger renders the popover's, so one button has both. */}
      <Tooltip>
        <TooltipTrigger
          as={(tooltipProps: object) => (
            <PopoverTrigger
              as={Button<'button'>}
              variant="outline"
              size="icon"
              class="relative size-9"
              aria-label={label()}
              {...tooltipProps}
            >
              <SettingsIcon aria-hidden="true" />
              <Show when={leftOut()}>
                <span
                  aria-hidden="true"
                  class="bg-primary text-primary-foreground absolute -top-1.5 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] leading-none font-medium tabular-nums"
                >
                  {leftOut()}
                </span>
              </Show>
            </PopoverTrigger>
          )}
        />
        <TooltipContent>{label()}</TooltipContent>
      </Tooltip>
      <PopoverContent
        // With the calendar events it can be taller than the room below its button, so it
        // scrolls.
        class="grid max-h-(--kb-popper-content-available-height) gap-4 overflow-y-auto"
        aria-labelledby="view-settings-title"
        // Kobalte's toggle groups take Escape to clear their selection and block the popover's
        // dismiss, so the popover closes here, which runs first.
        onEscapeKeyDown={() => setOpen(false)}
      >
        <h2 id="view-settings-title" class="leading-none font-medium">
          {m.timer_view()}
        </h2>
        <div class="grid gap-2">
          <span class="text-sm leading-none font-medium" id="view-layout-label">
            {m.timer_view_layout()}
          </span>
          <ToggleGroup
            variant="outline"
            size="sm"
            class="justify-start"
            aria-labelledby="view-layout-label"
            value={props.settings.timerLayout}
            onChange={(value) => value && update({ timerLayout: value as Settings['timerLayout'] })}
          >
            <For each={LAYOUTS}>
              {(option) => <ToggleGroupItem value={option.value}>{option.label()}</ToggleGroupItem>}
            </For>
          </ToggleGroup>
        </div>
        {/* The calendar has no summary: its day and week totals take its place. */}
        <Show when={props.settings.timerView === 'list'}>
          <Switch
            class="flex items-center justify-between gap-4"
            checked={props.settings.showSummary}
            onChange={(showSummary) => update({ showSummary })}
          >
            <SwitchLabel>{m.settings_show_summary()}</SwitchLabel>
            <SwitchControl>
              <SwitchThumb />
            </SwitchControl>
          </Switch>
        </Show>
        <Switch
          class="flex items-center justify-between gap-4"
          checked={props.settings.compactButtons}
          onChange={(compactButtons) => update({ compactButtons })}
        >
          <SwitchLabel>{m.settings_compact_buttons()}</SwitchLabel>
          <SwitchControl>
            <SwitchThumb />
          </SwitchControl>
        </Switch>
        <Switch
          class="flex items-center justify-between gap-4"
          checked={props.settings.compactRows}
          onChange={(compactRows) => update({ compactRows })}
        >
          <SwitchLabel>{m.settings_compact_rows()}</SwitchLabel>
          <SwitchControl>
            <SwitchThumb />
          </SwitchControl>
        </Switch>
        <Switch
          class="flex items-center justify-between gap-4"
          checked={props.settings.wideTimer}
          onChange={(wideTimer) => update({ wideTimer })}
        >
          <div class="grid gap-1">
            <SwitchLabel>{m.settings_wide_timer()}</SwitchLabel>
            <SwitchDescription class="text-muted-foreground max-w-56 text-xs">
              {m.settings_wide_timer_description()}
            </SwitchDescription>
          </div>
          <SwitchControl>
            <SwitchThumb />
          </SwitchControl>
        </Switch>
        <Show when={props.events}>
          {(events) => (
            <>
              <Separator />
              <h3 class="text-sm leading-none font-medium">
                {m.events_title()}
                <Show when={events().leftOut}>
                  <span class="text-muted-foreground font-normal tabular-nums">
                    {' '}
                    {m.events_not_shown({ count: events().leftOut })}
                  </span>
                </Show>
              </h3>
              <EventFilterFields
                settings={props.settings}
                hidden={events().hidden}
                onError={props.onError}
              />
            </>
          )}
        </Show>
        <Separator />
        <Link
          from="/$org"
          to="/$org/settings"
          hash="preferences"
          class={cn(buttonVariants({ variant: 'link', size: 'sm' }), 'h-auto justify-start p-0')}
        >
          {m.timer_view_all_settings()}
        </Link>
      </PopoverContent>
    </Popover>
  )
}
