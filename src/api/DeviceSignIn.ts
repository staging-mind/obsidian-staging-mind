import { isRecord } from "../settings/pluginSettings";
import { ApiProblem } from "./HttpTransport";
import type { StagingMindApiClient } from "./StagingMindApiClient";

export const OBSIDIAN_CLIENT_ID = "stagingmind-obsidian";

const DEVICE_CODE_GRANT_TYPE = "urn:ietf:params:oauth:grant-type:device_code";
const SLOW_DOWN_EXTRA_SECONDS = 5;
const MAXIMUM_POLL_FAILURES_IN_A_ROW = 6;

export interface DeviceCode {
  readonly deviceCode: string;
  readonly userCode: string;
  readonly approvalAddress: string;
  readonly expiresInSeconds: number;
  readonly intervalSeconds: number;
}

export interface ApprovedSignIn {
  readonly token: string;
  readonly expiresInSeconds: number | null;
}

export type PollOutcome =
  | { readonly kind: "approved"; readonly signIn: ApprovedSignIn }
  | { readonly kind: "waiting"; readonly extraSeconds: number }
  | { readonly kind: "failed"; readonly message: string };

export class DeviceSignIn {
  private isCancelled = false;

  /**
   * Creates the sign-in with a one-time code: the plugin asks Staging Mind for a code, the person approves it on
   * app.stagingmind.dev, and the plugin picks up a token. No password is ever typed into Obsidian.
   * @param api The Staging Mind API, without a token.
   * @param pause How to wait between polls.
   * @param now The clock.
   * @param clientId Who is asking, as Staging Mind knows it.
   * @returns A new DeviceSignIn.
   */
  constructor(
    private readonly api: StagingMindApiClient,
    private readonly pause: (milliseconds: number) => Promise<unknown>,
    private readonly now: () => number = Date.now,
    private readonly clientId: string = OBSIDIAN_CLIENT_ID,
  ) {}

  /**
   * Asks Staging Mind for a one-time code and where to approve it.
   * @returns The codes, the approval address and how often to poll.
   * @throws ApiProblem when Staging Mind refuses or can't be reached.
   */
  async requestCode(): Promise<DeviceCode> {
    const reply = await this.api.send("POST", "/api/auth/device/code", { client_id: this.clientId });
    const code = readDeviceCode(reply.body);
    if (reply.status !== 200 || code === null) {
      throw new ApiProblem("Couldn't start signing in to Staging Mind. Try again in a minute.", reply.status);
    }
    return code;
  }

  /**
   * Waits until the code is approved, denied or runs out. A few failed polls in a row are waited out.
   * @param code The code from requestCode.
   * @returns The token and how long it lasts.
   * @throws ApiProblem when the code is denied, runs out, the sign-in is cancelled, or Staging Mind stays unreachable.
   */
  async waitForApproval(code: DeviceCode): Promise<ApprovedSignIn> {
    const deadline = this.now() + code.expiresInSeconds * 1000;
    let intervalSeconds = Math.max(code.intervalSeconds, 1);
    let failuresInARow = 0;
    while (this.now() < deadline && !this.isCancelled) {
      await this.pause(intervalSeconds * 1000);
      const outcome = this.isCancelled ? null : await this.poll(code.deviceCode).catch(() => null);
      if (outcome === null) {
        failuresInARow += 1;
        if (failuresInARow >= MAXIMUM_POLL_FAILURES_IN_A_ROW && !this.isCancelled) {
          throw new ApiProblem("Lost touch with Staging Mind while waiting for approval. Try again.", null);
        }
        continue;
      }
      failuresInARow = 0;
      if (outcome.kind === "approved") {
        return outcome.signIn;
      }
      if (outcome.kind === "failed") {
        throw new ApiProblem(outcome.message, null);
      }
      intervalSeconds += outcome.extraSeconds;
    }
    throw new ApiProblem(
      this.isCancelled ? "Signing in was cancelled." : "The sign-in code ran out before it was approved. Try again.",
      null,
    );
  }

  /**
   * Stops waiting for approval.
   * @returns Nothing.
   */
  cancel(): void {
    this.isCancelled = true;
  }

  /**
   * Asks once whether the code has been approved.
   * @param deviceCode The device code.
   * @returns Approved with the token, still waiting, or failed with the reason.
   */
  async poll(deviceCode: string): Promise<PollOutcome> {
    const reply = await this.api.send("POST", "/api/auth/device/token", {
      grant_type: DEVICE_CODE_GRANT_TYPE,
      device_code: deviceCode,
      client_id: this.clientId,
    });
    const body = isRecord(reply.body) ? reply.body : {};
    if (reply.status === 200 && typeof body.access_token === "string" && body.access_token !== "") {
      const expiresInSeconds = typeof body.expires_in === "number" ? body.expires_in : null;
      return { kind: "approved", signIn: { token: body.access_token, expiresInSeconds } };
    }
    return readPollRefusal(body);
  }
}

/**
 * Reads the device code reply.
 * @param body The reply body.
 * @returns The code, or null when the reply isn't one.
 */
export function readDeviceCode(body: unknown): DeviceCode | null {
  if (!isRecord(body)) {
    return null;
  }
  const { device_code, user_code, verification_uri, verification_uri_complete, expires_in, interval } = body;
  if (typeof device_code !== "string" || typeof user_code !== "string" || typeof verification_uri !== "string") {
    return null;
  }
  return {
    deviceCode: device_code,
    userCode: user_code,
    approvalAddress:
      typeof verification_uri_complete === "string"
        ? verification_uri_complete
        : `${verification_uri}?user_code=${encodeURIComponent(user_code)}`,
    expiresInSeconds: typeof expires_in === "number" && expires_in > 0 ? expires_in : 600,
    intervalSeconds: typeof interval === "number" && interval >= 0 ? interval : 5,
  };
}

/**
 * Reads why Staging Mind has not handed over a token yet, following the device flow's error codes.
 * @param body The error reply.
 * @returns Waiting, waiting longer, or failed with a plain-English reason.
 */
export function readPollRefusal(body: Record<string, unknown>): PollOutcome {
  switch (body.error) {
    case "authorization_pending":
      return { kind: "waiting", extraSeconds: 0 };
    case "slow_down":
      return { kind: "waiting", extraSeconds: SLOW_DOWN_EXTRA_SECONDS };
    case "access_denied":
      return { kind: "failed", message: "The sign-in was denied in the browser. Nothing was signed in." };
    case "expired_token":
      return { kind: "failed", message: "The sign-in code ran out before it was approved. Try again." };
    default:
      return { kind: "failed", message: "Signing in to Staging Mind failed. Try again." };
  }
}
