# Maintaining the editor

## Project files and autosave

The editor stores immutable snapshots. An edit changes the snapshot reference.
Undo and redo also change that reference and must be saved. Opening a project
establishes a new baseline and clears history only after storage commits.

| When changing…                                | Start in `components/editor/` | Check                                                                                           |
| --------------------------------------------- | ----------------------------- | ----------------------------------------------------------------------------------------------- |
| Project commands and undo history             | `useEditorProjects.ts`        | A failed command leaves the open document and undo stack intact.                                |
| Autosave, startup or renaming                 | `useProjectPersistence.ts`    | A write acknowledges only the snapshot it captured. An edit made during that write stays dirty. |
| Creating, copying or switching projects       | `EditorProjectActivation.ts`  | Resolve the source inside the transaction. Opening an existing file preserves its revision.     |
| Deletion and recovery                         | `EditorProjectDeletion.ts`    | The replacement must be current before deleting the old document. Recovery can run repeatedly.  |
| JSON format, validation or file limits        | `EditorDocumentModel.ts`      | Test imported files and local documents. External imports get a new identity.                   |
| Opening or downloading a file                 | `ProjectFile.ts`              | Keep the picker in the click gesture. A successful download does not clear an autosave error.   |
| Local records and the recent files index      | `ProjectRepository.ts`        | Keep the document and its indexed revision in sync.                                             |
| IndexedDB, migration or localStorage fallback | `ProjectStorage.ts`           | An aborted transaction must leave the cache unchanged.                                          |

For a write, call `withProjectStorage` and pass its store to all reads and
writes inside the callback. The callback runs synchronously under the storage
lock. Await the outer promise before updating the editor. The recent files
index tells other tabs when to refresh their cached documents.

During reload, `ProjectReload.ts` can recover a pending edit from session
storage. The saved project ID and revision must both match. A newer revision
takes precedence over the recovery copy.

Use `projectTestFixtures.ts` for in-memory stores and injected write failures.
Use `useEditorProjects.test.tsx` for command ordering and history. Use
`e2e/project-storage.e2e.ts` for actual IndexedDB commits and cross-tab behavior.

## SVG geometry

Start with `components/3d/SvgModelBuilder.ts`. Worker precomputation and mesh
creation share `collectCutBody` so they weld the same visible shapes. A slash
overlay remains separate. Both initial builds and animated depth updates use
`createLayerOffset` in `SvgModelDepth.ts`. When an update changes bevel topology,
the renderer must rebuild the mesh.

For carved finishes, `StraightSkeleton.ts` is the entry point. Its internal
modules live in `components/3d/skeleton/`.

1. `contours.ts` normalizes scale and winding, removes degeneracies and yields
   progressively simplified contours only when an earlier attempt fails.
2. `wavefront.ts` processes edge and split events to produce skeleton arcs.
   The outer contour runs clockwise and holes run counterclockwise.
3. `roof.ts` walks the planar graph and checks that ridges stay in the fill.
4. `StraightSkeleton.ts` converts valid faces and matching wall contours back to
   input units. A null result selects the fallback in `SvgShapeGeometry.ts`.

Shared vector operations and working units live in `geometry.ts`. Keep numerical
changes separate from structural changes. Check winding, holes, symmetric
shapes and degenerate inputs with `pnpm exec vitest run components/3d`.
