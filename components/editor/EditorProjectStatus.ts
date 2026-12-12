export type ProjectPersistStatus = "restoring" | "saving" | "saved" | "error"

export type ProjectActionKind = "create" | "duplicate" | "delete"

export type ProjectActionError = {
  surface: "projects-dialog"
  action: ProjectActionKind
  message: string
}

export const createProjectActionError = (
  action: ProjectActionKind,
  message: string
): ProjectActionError => ({
  surface: "projects-dialog",
  action,
  message,
})

export const projectsDialogErrorText = (
  error: ProjectActionError | null | undefined
) => (error?.surface === "projects-dialog" ? error.message : null)

export const applySuccessfulBackup = ({
  persistStatus,
  persistMessage,
}: {
  persistStatus: ProjectPersistStatus
  persistMessage: string
}) => ({
  persistStatus,
  persistMessage:
    persistStatus === "error" ? persistMessage : "Copy downloaded.",
})
