import type {
  AccountFileListResponse,
  AccountFileResponse,
  AccountFileSummary,
} from "@stagingmind/domain/context/accountFileContracts";
import { isRecord } from "../settings/pluginSettings";
import type { ApiClient, SourceNote, SourceNoteRemoval } from "./ApiClient";
import { ApiProblem, type HttpMethod, type HttpReply, type HttpTransport } from "./HttpTransport";

export const SOURCE_NOTES_PATH = "/api/context/source-notes";
export const SIGNED_OUT_MESSAGE = "Your Staging Mind sign-in has run out or was signed out. Sign in again in settings.";

const HTTP_STATUS = { ok: 200, unauthorized: 401, paymentRequired: 402, notFound: 404, tooMany: 429 } as const;

export class StagingMindApiClient implements ApiClient {
  /**
   * Creates the client for the Staging Mind API: the notes Staging Mind writes for the person, and changed notes from
   * ticked areas. It holds no limits; the API decides what each plan may do.
   * @param apiUrl The API's address, such as https://api.stagingmind.dev.
   * @param token The bearer token from signing in, or null before signing in.
   * @param transport Sends the requests; Obsidian's requestUrl in the plugin.
   * @returns A new StagingMindApiClient.
   */
  constructor(
    readonly apiUrl: string,
    private readonly token: string | null,
    private readonly transport: HttpTransport,
  ) {}

  /**
   * Lists the notes Staging Mind writes for the person to keep in their vault, without their text.
   * @returns The files.
   * @throws ApiProblem when not signed in or the request fails.
   */
  async listAccountFiles(): Promise<readonly AccountFileSummary[]> {
    const reply = await this.send("GET", "/api/context/vault-copies");
    const body = expectSuccess(reply) as AccountFileListResponse;
    return Array.isArray(body.files) ? body.files : [];
  }

  /**
   * Reads one of the account's files.
   * @param path The file's account path.
   * @returns Its text.
   * @throws ApiProblem when not signed in, the file is gone, or the request fails.
   */
  async readAccountFile(path: string): Promise<string> {
    const reply = await this.send("GET", `/api/context/file?path=${encodeURIComponent(path)}`);
    const body = expectSuccess(reply) as AccountFileResponse;
    return typeof body.text === "string" ? body.text : "";
  }

  /**
   * Writes one of the files Staging Mind keeps with the account, such as a write-up with an action ticked.
   * @param path The file's account path.
   * @param text Its new text.
   * @returns When Staging Mind has kept it.
   * @throws ApiProblem when not signed in, the account is full, or the request fails.
   */
  async writeAccountFile(path: string, text: string): Promise<void> {
    expectSuccess(await this.send("PUT", "/api/context/file", { path, text }));
  }

  /**
   * Asks, without sending any note, whether this Staging Mind takes changed notes from ticked areas. An empty request
   * is refused as invalid when it does, and not found when it doesn't.
   * @returns True when changed notes can be sent.
   * @throws ApiProblem when not signed in or Staging Mind can't be reached.
   */
  async takesSourceNotes(): Promise<boolean> {
    const reply = await this.send("POST", SOURCE_NOTES_PATH, {});
    if (reply.status === HTTP_STATUS.unauthorized) {
      throw new ApiProblem(SIGNED_OUT_MESSAGE, reply.status);
    }
    return reply.status !== HTTP_STATUS.notFound;
  }

  /**
   * Sends one new or changed note from a ticked area, to be kept with the account, encrypted, in place of its copy.
   * @param note The vault's name, the note's path and its text.
   * @returns When Staging Mind has kept it.
   * @throws ApiProblem when not signed in, a limit is reached, or the request fails.
   */
  async sendSourceNote(note: SourceNote): Promise<void> {
    expectSuccess(await this.send("POST", SOURCE_NOTES_PATH, note));
  }

  /**
   * Removes a note's copy from the account, after it was deleted, moved out of the ticked areas or hidden.
   * @param note The vault's name and the note's path.
   * @returns When Staging Mind has removed it.
   * @throws ApiProblem when not signed in or the request fails.
   */
  async removeSourceNote(note: SourceNoteRemoval): Promise<void> {
    const query = new URLSearchParams({ vaultName: note.vaultName, path: note.path }).toString();
    expectSuccess(await this.send("DELETE", `${SOURCE_NOTES_PATH}?${query}`));
  }

  /**
   * Reads who the bearer token belongs to.
   * @returns The signed-in person's email, or null when the token no longer works.
   * @throws ApiProblem when Staging Mind can't be reached.
   */
  async signedInEmail(): Promise<string | null> {
    const reply = await this.send("GET", "/api/auth/get-session");
    const user = isRecord(reply.body) && isRecord(reply.body.user) ? reply.body.user : null;
    return reply.status === HTTP_STATUS.ok && user !== null && typeof user.email === "string" ? user.email : null;
  }

  /**
   * Ends the sign-in session, so the token stops working everywhere.
   * @returns When Staging Mind has answered.
   * @throws ApiProblem when Staging Mind can't be reached.
   */
  async signOut(): Promise<void> {
    await this.send("POST", "/api/auth/sign-out", {});
  }

  /**
   * Sends a request with the bearer token and returns the status and JSON reply, whatever the status.
   * @param method The HTTP method.
   * @param pathname The API path, with any query.
   * @param body The JSON body, if any.
   * @returns The reply.
   * @throws ApiProblem when Staging Mind can't be reached.
   */
  async send(method: HttpMethod, pathname: string, body?: unknown): Promise<HttpReply> {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
    }
    if (this.token !== null) {
      headers.Authorization = `Bearer ${this.token}`;
    }
    const url = new URL(pathname, this.apiUrl).toString();
    return this.transport
      .send({ method, url, headers, body: body === undefined ? undefined : JSON.stringify(body) })
      .catch(() => {
        throw new ApiProblem(`Couldn't reach Staging Mind at ${this.apiUrl}. Check your connection.`, null);
      });
  }
}

/**
 * Returns the reply body when the request worked, or explains what went wrong.
 * @param reply The status and body.
 * @returns The body.
 * @throws ApiProblem for any status outside 200 to 299.
 */
export function expectSuccess(reply: HttpReply): unknown {
  if (reply.status >= 200 && reply.status < 300) {
    return reply.body;
  }
  throw new ApiProblem(describeFailure(reply), reply.status);
}

/**
 * Explains a failed reply in plain English, with what to do next.
 * @param reply The status and body.
 * @returns The message.
 */
export function describeFailure(reply: HttpReply): string {
  const serverMessage = isRecord(reply.body) && typeof reply.body.error === "string" ? reply.body.error : null;
  if (reply.status === HTTP_STATUS.unauthorized) {
    return SIGNED_OUT_MESSAGE;
  }
  if (reply.status === HTTP_STATUS.paymentRequired) {
    return serverMessage ?? "Your Staging Mind plan doesn't include this. See your plan on app.stagingmind.dev.";
  }
  if (reply.status === HTTP_STATUS.tooMany) {
    return serverMessage ?? "Staging Mind is busy with your account just now. Try again in a few minutes.";
  }
  return serverMessage ?? `Staging Mind answered with an error (status ${reply.status}). Try again in a minute.`;
}
