import type { HttpReply, HttpRequest, HttpTransport } from "../HttpTransport";

export class FakeTransport implements HttpTransport {
  readonly requests: HttpRequest[] = [];
  private readonly replies: (HttpReply | Error)[] = [];

  queue(...replies: (HttpReply | Error)[]): this {
    this.replies.push(...replies);
    return this;
  }

  async send(request: HttpRequest): Promise<HttpReply> {
    this.requests.push(request);
    const reply = this.replies.shift() ?? { status: 200, body: {} };
    if (reply instanceof Error) {
      throw reply;
    }
    return reply;
  }
}
