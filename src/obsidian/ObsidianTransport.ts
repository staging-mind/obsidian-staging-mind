import { requestUrl } from "obsidian";
import type { HttpReply, HttpRequest, HttpTransport } from "../api/HttpTransport";

export class ObsidianTransport implements HttpTransport {
  /**
   * Sends a request with Obsidian's requestUrl, which works on desktop and on phones and isn't held back by the
   * browser's cross-origin rules.
   * @param request The method, address, headers and body.
   * @returns The status and the JSON reply, or null when the reply isn't JSON.
   */
  async send(request: HttpRequest): Promise<HttpReply> {
    const response = await requestUrl({
      url: request.url,
      method: request.method,
      headers: { ...request.headers },
      body: request.body,
      throw: false,
    });
    return { status: response.status, body: readJson(response.text) };
  }
}

/**
 * Reads a reply's text as JSON.
 * @param text The reply's text.
 * @returns The parsed value, or null when it isn't JSON.
 */
function readJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
