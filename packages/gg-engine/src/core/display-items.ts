/**
 * A transcript item a UI saved with the session (`display_item` entries). The
 * engine only checks `kind` and `id`; the UI that wrote it owns the rest.
 */
export interface DisplayItem {
  kind: string;
  id: string;
}
