import { render, screen, waitFor } from '@solidjs/testing-library'
import userEvent from '@testing-library/user-event'
import { createSignal } from 'solid-js'
import { describe, expect, test, vi } from 'vitest'
import { ProjectSelect } from './project-select'

const projects = [{ id: 'p1', name: 'Snowtime', archivedAt: null, color: '#3b82b8' }]

describe('ProjectSelect', () => {
  test('Tab in the open list closes it and keeps focus on the picker', async () => {
    render(() => (
      <ProjectSelect
        id="project"
        label="Project"
        projects={projects}
        value=""
        onChange={() => {}}
      />
    ))
    const trigger = screen.getByLabelText('Project')
    trigger.focus()
    await userEvent.keyboard('{Enter}')
    await screen.findByRole('listbox')

    await userEvent.keyboard('{Tab}')
    await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument())
    expect(trigger).toHaveFocus()
  })

  test('selecting the option already shown is a pick, though the value stays', async () => {
    const onChange = vi.fn()
    const onPick = vi.fn()
    render(() => (
      <ProjectSelect
        id="project"
        label="Project"
        projects={projects}
        value=""
        onChange={onChange}
        onPick={onPick}
      />
    ))
    await userEvent.click(screen.getByLabelText('Project'))
    await userEvent.click(await screen.findByRole('option', { name: 'No project' }))
    expect(onPick).toHaveBeenCalledWith('')
    expect(onChange).not.toHaveBeenCalled()

    await userEvent.click(screen.getByLabelText('Project'))
    await userEvent.click(await screen.findByRole('option', { name: 'Snowtime' }))
    expect(onPick).toHaveBeenLastCalledWith('p1')
    expect(onChange).toHaveBeenCalledWith('p1')
  })

  test('options that change under the shown value are no pick', async () => {
    const onPick = vi.fn()
    const [loaded, setLoaded] = createSignal<typeof projects>([])
    render(() => (
      <ProjectSelect
        id="project"
        label="Project"
        projects={loaded()}
        value="p1"
        onChange={() => {}}
        onPick={onPick}
      />
    ))
    setLoaded(projects)
    await waitFor(() => expect(screen.getByLabelText('Project')).toHaveTextContent('Snowtime'))
    expect(onPick).not.toHaveBeenCalled()
  })
})
