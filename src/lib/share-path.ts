export function isSharePath(path: unknown): path is string {
  return typeof path === 'string' && /^\/s\/[0-9a-f]{32}\/(?:(?:d|c)\/[1-9]\d*|s\/\d{6})\.json$/.test(path);
}
