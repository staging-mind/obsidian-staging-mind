import { actionsBoardMarkdown, actionsByProject } from "@stagingmind/domain/meetingNotes/actionsBoard";
import { readMeetingNote } from "@stagingmind/domain/meetingNotes/meetingNoteReading";
import { describe, expect, it } from "vitest";
import { FakeApiClient } from "../api/testing/FakeApiClient";
import { withStagingMindId } from "../mirror/stagingMindId";
import { DEFAULT_SETTINGS } from "../settings/pluginSettings";
import { FakeVault } from "../vault/testing/FakeVault";
import { BoardTicks, type BoardTicksMemory } from "./BoardTicks";

const STANDUP_PATH = "Meetings/2026-11-30 Standup.md";
const STANDUP = "---\nprojects: [billing]\n---\n## Actions\n- [ ] Fix the invoice\n- [ ] Call Sam\n";
const OTHER_PATH = "Meetings/2026-11-29 Review.md";
const OTHER = "## Actions\n- [ ] Read the plan\n";
const BOARD = actionsBoardMarkdown(
  actionsByProject([readMeetingNote(STANDUP_PATH, STANDUP), readMeetingNote(OTHER_PATH, OTHER)]),
);
const COPIED = withStagingMindId(BOARD, "Actions.md");
const BOARD_IN_VAULT = "Staging Mind/Actions.md";
const MEMORY: BoardTicksMemory = {
  mirrorFolder: DEFAULT_SETTINGS.mirrorFolder,
  copiedBoard: COPIED,
  mirroredFiles: {},
};

/**
 * Makes an account with the two write-ups and the board.
 * @returns The fake API.
 */
function accountWithBoard(): FakeApiClient {
  return new FakeApiClient()
    .withFile(STANDUP_PATH, STANDUP)
    .withFile(OTHER_PATH, OTHER)
    .withFile("Actions.md", BOARD, "2026-11-30T12:00:00.000Z");
}

describe("BoardTicks", () => {
  it("ticks the action in its write-up and writes the account's board again with it done", async () => {
    const api = accountWithBoard();
    const vault = new FakeVault().withNote(BOARD_IN_VAULT, COPIED.replace("- [ ] Call Sam", "- [x] Call Sam"));
    const result = await new BoardTicks(api, vault).send(await api.listAccountFiles(), MEMORY);
    expect(result).toEqual({ isSettled: true, sentTicks: 1, copiedBoard: vault.files.get(BOARD_IN_VAULT) });
    expect(api.files.get(STANDUP_PATH)?.text).toContain("- [x] Call Sam");
    expect(api.files.get(STANDUP_PATH)?.text).toContain("- [ ] Fix the invoice");
    const board = api.files.get("Actions.md")?.text ?? "";
    expect(board.indexOf("- [x] Call Sam")).toBeGreaterThan(board.indexOf("## Done"));
    expect(board).toContain("Read the plan");
    expect(api.writtenPaths).toEqual([STANDUP_PATH, "Actions.md"]);
    expect(vault.writes).toEqual([]);
  });

  it("unticks an action the person unticked", async () => {
    const tickedStandup = STANDUP.replace("- [ ] Call Sam", "- [x] Call Sam");
    const board = actionsBoardMarkdown(actionsByProject([readMeetingNote(STANDUP_PATH, tickedStandup)]));
    const api = new FakeApiClient().withFile(STANDUP_PATH, tickedStandup).withFile("Actions.md", board);
    const copied = withStagingMindId(board, "Actions.md");
    const vault = new FakeVault().withNote(BOARD_IN_VAULT, copied.replace("- [x] Call Sam", "- [ ] Call Sam"));
    const memory = { ...MEMORY, copiedBoard: copied };
    const result = await new BoardTicks(api, vault).send(await api.listAccountFiles(), memory);
    expect(result.sentTicks).toBe(1);
    expect(api.files.get(STANDUP_PATH)?.text).toContain("- [ ] Call Sam");
  });

  it("reads and writes nothing when the board is as it was copied, missing, or not Staging Mind's", async () => {
    const api = accountWithBoard();
    const unchanged = new FakeVault().withNote(BOARD_IN_VAULT, COPIED);
    expect(await new BoardTicks(api, unchanged).send(await api.listAccountFiles(), MEMORY)).toEqual({
      isSettled: true,
      sentTicks: 0,
      copiedBoard: COPIED,
    });
    const personsOwn = new FakeVault().withNote(BOARD_IN_VAULT, BOARD.replace("- [ ] Call Sam", "- [x] Call Sam"));
    expect((await new BoardTicks(api, personsOwn).send(await api.listAccountFiles(), MEMORY)).sentTicks).toBe(0);
    expect((await new BoardTicks(api, new FakeVault()).send(await api.listAccountFiles(), MEMORY)).sentTicks).toBe(0);
    expect(api.readPaths).toEqual([]);
    expect(api.writtenPaths).toEqual([]);
  });

  it("reads only the write-ups whose cards changed", async () => {
    const api = accountWithBoard();
    const vault = new FakeVault().withNote(
      BOARD_IN_VAULT,
      COPIED.replace("- [ ] Read the plan", "- [x] Read the plan"),
    );
    await new BoardTicks(api, vault).send(await api.listAccountFiles(), MEMORY);
    expect(api.readPaths[0]).toBe(OTHER_PATH);
    expect(api.files.get(OTHER_PATH)?.text).toContain("- [x] Read the plan");
  });

  it("uses the account's board as the copy when it wasn't remembered but the vault's copy is current", async () => {
    const api = accountWithBoard();
    const vault = new FakeVault().withNote(BOARD_IN_VAULT, COPIED.replace("- [ ] Call Sam", "- [x] Call Sam"));
    const mirroredFiles = { "Actions.md": { updatedAt: "2026-11-30T12:00:00.000Z", vaultPath: BOARD_IN_VAULT } };
    const memory = { ...MEMORY, copiedBoard: null, mirroredFiles };
    expect((await new BoardTicks(api, vault).send(await api.listAccountFiles(), memory)).sentTicks).toBe(1);
    const unknown = { ...MEMORY, copiedBoard: null };
    const again = new FakeVault().withNote(BOARD_IN_VAULT, COPIED.replace("- [ ] Fix", "- [x] Fix"));
    expect(await new BoardTicks(api, again).send(await api.listAccountFiles(), unknown)).toEqual({
      isSettled: true,
      sentTicks: 0,
      copiedBoard: again.files.get(BOARD_IN_VAULT),
    });
  });

  it("leaves the board unsettled, remembering the old copy, when a tick can't be sent", async () => {
    const api = accountWithBoard();
    api.refusals.set(STANDUP_PATH, 429);
    const vault = new FakeVault().withNote(BOARD_IN_VAULT, COPIED.replace("- [ ] Call Sam", "- [x] Call Sam"));
    expect(await new BoardTicks(api, vault).send(await api.listAccountFiles(), MEMORY)).toEqual({
      isSettled: false,
      sentTicks: 0,
      copiedBoard: COPIED,
    });
  });

  it("lets a run-out sign-in through", async () => {
    const api = accountWithBoard();
    const files = await api.listAccountFiles();
    api.refusals.set(STANDUP_PATH, 401);
    const vault = new FakeVault().withNote(BOARD_IN_VAULT, COPIED.replace("- [ ] Call Sam", "- [x] Call Sam"));
    await expect(new BoardTicks(api, vault).send(files, MEMORY)).rejects.toMatchObject({ status: 401 });
  });
});
