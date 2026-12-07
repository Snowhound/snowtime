// The project that follows the typed description in the timer and the entry popover
// (docs/architecture/timer.md, "Recent work"). A description typed in full that matches
// used work sets that work's project, unless the user picked a project in this edit; typing
// on past the match puts back the project the fill replaced.
import type { RecentWork } from '~/server/entries/entries.schemas'
import { matchProject } from './entries'

export function createProjectFill(fields: {
  // The project field's value, '' for none.
  project: () => string
  setProject: (projectId: string) => void
  // Whether the user picked a project in this edit, "No project" included.
  picked: () => boolean
  // The project the fill replaced, null while it hasn't filled. The caller keeps it, so a
  // kept draft can carry it.
  fallback: () => string | null
  setFallback: (projectId: string | null) => void
  // The work to match (mergeWork).
  work: () => readonly RecentWork[]
}) {
  return {
    typed(description: string) {
      if (fields.picked()) return
      const match = matchProject(fields.work(), description)
      const fallback = fields.fallback()
      if (match !== undefined) {
        if (fallback === null) fields.setFallback(fields.project())
        fields.setProject(match ?? '')
      } else if (fallback !== null) {
        fields.setProject(fallback)
        fields.setFallback(null)
      }
    },
    // The project now comes from elsewhere, such as picked work, and typing on keeps it.
    keep() {
      fields.setFallback(null)
    },
  }
}
