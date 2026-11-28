export type HttpMethod = "GET" | "POST" | "PUT" | "DELETE";

export interface HttpRequest {
  readonly method: HttpMethod;
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: string;
}

export interface HttpReply {
  readonly status: number;
  readonly body: unknown;
}

export interface HttpTransport {
  send(request: HttpRequest): Promise<HttpReply>;
}

export class ApiProblem extends Error {
  /**
   * Creates a problem talking to Staging Mind, with a message the person can act on.
   * @param message What went wrong and what to do, in plain English.
   * @param status The reply's status, or null when Staging Mind couldn't be reached.
   * @returns A new ApiProblem.
   */
  constructor(
    message: string,
    readonly status: number | null,
  ) {
    super(message);
    this.name = "ApiProblem";
  }
}
