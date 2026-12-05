import { describe, expect, it } from "vitest";
import { ApiProblem } from "./HttpTransport";
import { SIGNED_OUT_MESSAGE, SOURCE_NOTES_PATH, StagingMindApiClient } from "./StagingMindApiClient";
import { FakeTransport } from "./testing/FakeTransport";

const API_URL = "https://api.stagingmind.dev";

describe("StagingMindApiClient", () => {
  it("lists and reads account files with the bearer token", async () => {
    const transport = new FakeTransport().queue(
      { status: 200, body: { files: [{ path: "A.md", characters: 3, updatedAt: "2026-11-14T10:00:00.000Z" }] } },
      { status: 200, body: { path: "Meetings/A b.md", text: "Hi", updatedAt: "2026-11-14T10:00:00.000Z" } },
    );
    const client = new StagingMindApiClient(API_URL, "token-1", transport);
    expect((await client.listAccountFiles()).map((file) => file.path)).toEqual(["A.md"]);
    expect(await client.readAccountFile("Meetings/A b.md")).toBe("Hi");
    expect(transport.requests[0]).toMatchObject({
      method: "GET",
      url: `${API_URL}/api/context/vault-copies`,
      headers: { Authorization: "Bearer token-1" },
    });
    expect(transport.requests[1]?.url).toBe(`${API_URL}/api/context/file?path=Meetings%2FA%20b.md`);
  });

  it("writes an account file with the bearer token", async () => {
    const transport = new FakeTransport().queue({ status: 200, body: { path: "Actions.md" } });
    await new StagingMindApiClient(API_URL, "token-1", transport).writeAccountFile("Actions.md", "Board");
    expect(transport.requests[0]).toMatchObject({
      method: "PUT",
      url: `${API_URL}/api/context/file`,
      headers: { Authorization: "Bearer token-1", "Content-Type": "application/json" },
      body: JSON.stringify({ path: "Actions.md", text: "Board" }),
    });
    const full = new FakeTransport().queue({ status: 413, body: { error: "Your account is full." } });
    await expect(new StagingMindApiClient(API_URL, "t", full).writeAccountFile("A.md", "x")).rejects.toThrow(
      "Your account is full.",
    );
  });

  it("explains a run-out sign-in and an unreachable API", async () => {
    const signedOut = new StagingMindApiClient(API_URL, "old", new FakeTransport().queue({ status: 401, body: {} }));
    await expect(signedOut.listAccountFiles()).rejects.toThrow(SIGNED_OUT_MESSAGE);
    const offline = new StagingMindApiClient(API_URL, "t", new FakeTransport().queue(new Error("offline")));
    await expect(offline.listAccountFiles()).rejects.toBeInstanceOf(ApiProblem);
  });

  it("asks whether changed notes are taken without sending a note", async () => {
    const transport = new FakeTransport().queue({ status: 404, body: {} }, { status: 400, body: {} });
    const client = new StagingMindApiClient(API_URL, "t", transport);
    expect(await client.takesSourceNotes()).toBe(false);
    expect(await client.takesSourceNotes()).toBe(true);
    expect(transport.requests.map((request) => [request.url, request.body])).toEqual([
      [`${API_URL}${SOURCE_NOTES_PATH}`, "{}"],
      [`${API_URL}${SOURCE_NOTES_PATH}`, "{}"],
    ]);
  });

  it("reads the signed-in email, or null for a token that no longer works", async () => {
    const transport = new FakeTransport().queue(
      { status: 200, body: { user: { email: "a@example.com" } } },
      { status: 200, body: null },
    );
    const client = new StagingMindApiClient(API_URL, "t", transport);
    expect(await client.signedInEmail()).toBe("a@example.com");
    expect(await client.signedInEmail()).toBeNull();
  });
});
