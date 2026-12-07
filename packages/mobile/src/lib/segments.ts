/**
 * SPEC 0072 — segments of a tab (pure). A tab shows one segment at a time; the active one
 * comes from the `segment` route param so a link can open it directly (deep link).
 */

export interface SegmentDef<K extends string> {
  key: K;
  label: string;
}

/**
 * The segment to show for a route param: the param when it names one of `segments`
 * (route params are untyped at runtime), otherwise the first segment.
 */
export function resolveSegment<K extends string>(segments: ReadonlyArray<SegmentDef<K>>, param: unknown): K {
  const match = segments.find((s) => s.key === param);
  return (match ?? segments[0]).key;
}
