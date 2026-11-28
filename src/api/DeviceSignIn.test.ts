import { describe, expect, it } from "vitest";
import { DeviceSignIn, OBSIDIAN_CLIENT_ID } from "./DeviceSignIn";
import { StagingMindApiClient } from "./StagingMindApiClient";
import { FakeTransport } from "./testing/FakeTransport";

const CODE_REPLY = {
  status: 200,
  body: {
    device_code: "device-1",
    user_code: "ABCD1234",
    verification_uri: "https://app.stagingmind.dev/device",
    expires_in: 600,
    interval: 5,
  },
};

/**
 * Makes a sign-in whose clock moves on by each pause.
 * @param transport The fake transport.
 * @returns The sign-in.
 */
function signInOver(transport: FakeTransport): DeviceSignIn {
  let now = 0;
  const api = new StagingMindApiClient("https://api.stagingmind.dev", null, transport);
  return new DeviceSignIn(
    api,
    async (milliseconds) => {
      now += milliseconds;
    },
    () => now,
  );
}

describe("DeviceSignIn", () => {
  it("asks for a code as the Obsidian plugin and builds the approval link", async () => {
    const transport = new FakeTransport().queue(CODE_REPLY);
    const code = await signInOver(transport).requestCode();
    expect(code.approvalAddress).toBe("https://app.stagingmind.dev/device?user_code=ABCD1234");
    expect(JSON.parse(transport.requests[0]?.body ?? "")).toEqual({ client_id: OBSIDIAN_CLIENT_ID });
  });

  it("waits while approval is pending and slows down when asked, then returns the token", async () => {
    const transport = new FakeTransport().queue(
      CODE_REPLY,
      { status: 400, body: { error: "authorization_pending" } },
      { status: 400, body: { error: "slow_down" } },
      new Error("dropped"),
      { status: 200, body: { access_token: "token-1", expires_in: 3600 } },
    );
    const signIn = signInOver(transport);
    const approved = await signIn.waitForApproval(await signIn.requestCode());
    expect(approved).toEqual({ token: "token-1", expiresInSeconds: 3600 });
  });

  it("stops with a reason when the code is denied", async () => {
    const transport = new FakeTransport().queue(CODE_REPLY, { status: 400, body: { error: "access_denied" } });
    const signIn = signInOver(transport);
    await expect(signIn.waitForApproval(await signIn.requestCode())).rejects.toThrow("denied");
  });

  it("stops when cancelled", async () => {
    const transport = new FakeTransport().queue(CODE_REPLY);
    const signIn = signInOver(transport);
    const code = await signIn.requestCode();
    signIn.cancel();
    await expect(signIn.waitForApproval(code)).rejects.toThrow("cancelled");
  });
});
