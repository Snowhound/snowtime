// The project that follows the typed description in the timer and the entry popover
// (docs/architecture/timer.md, "Recent work"). A description typed in full that matches
// used work sets that work's project, unless the user picked a project in this edit; typing
// on past the match puts back the project the fill replaced.
import type { RecentWork } from '~/server/entries/entries.schemas'
import { canPick, matchProject } from './entries'

export function createProjectFill(fields: {
  // The project field's value, '' for none.
  project: () => string
  setProject: (projectId: string) => void
  // Whether the user picked a project in this edit, "No project" included.
  picked: () => boolean
  work: () => readonly RecentWork[]
  projects: () => readonly { id: string; archivedAt: Date | null }[]
}) {
  // The project before the fill changed it; undefined while it hasn't.
  let replaced: string | undefined

  return {
    typed(description: string) {
      if (fields.picked()) return
      const match = matchProject(fields.work(), description, (id) => canPick(fields.projects(), id))
      if (match !== undefined) {
        replaced ??= fields.project()
        fields.setProject(match ?? '')
      } else if (replaced !== undefined) {
        fields.setProject(replaced)
        replaced = undefined
      }
    },
    // The project now comes from elsewhere, such as picked work, and typing on keeps it.
    keep() {
      replaced = undefined
    },
  }
}
