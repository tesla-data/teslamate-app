export function isSharePath(path: unknown): path is string {
  return typeof path === 'string' && (/^\/s\/[0-9a-f]{32}\/(?:(?:d|c)\/[1-9]\d*|s\/\d{6}|f\/\d{4}(?:0[1-9]|1[0-2]))\.json$/.test(path) || /^\/s\/[0-9a-f]{32}\/f\/\d{4}(?:0[1-9]|1[0-2])-\d{4}(?:0[1-9]|1[0-2])$/.test(path));
}
