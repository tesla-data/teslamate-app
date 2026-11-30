export interface SessionCursor {
  endMicros: number;
  id: number;
}

export function compareSessions(a: SessionCursor, b: SessionCursor): number {
  return a.endMicros - b.endMicros || a.id - b.id;
}
