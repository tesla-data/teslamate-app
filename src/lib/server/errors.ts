// Only deliberately user-facing messages may be returned by the API.
export class DataError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
