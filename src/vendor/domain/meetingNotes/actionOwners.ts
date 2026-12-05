const OWN_OWNER_NAMES: ReadonlySet<string> = new Set(["me", "you", "i", "myself", "yourself"]);
const UNKNOWN_SPEAKER_PATTERN = /^speaker\s*\d+$/i;

/**
 * Says whether an action belongs to the person: it has no owner, is owned by "me" or "you", by their first name, or
 * by a speaker the transcript couldn't name, such as "Speaker 2", since owners are not always heard right. An action
 * owned by someone else by name is not theirs.
 * @param owner The owner as the note says it, or null.
 * @param firstName The person's first name, or "".
 * @returns True when the action is theirs or its owner can't be told apart from them.
 */
export function isOwnedByPerson(owner: string | null, firstName: string): boolean {
  if (owner === null) {
    return true;
  }
  const tidied = owner.trim().toLowerCase();
  const name = firstName.trim().toLowerCase();
  const ownerFirstName = tidied.split(/\s+/)[0] ?? "";
  return (
    tidied === "" ||
    OWN_OWNER_NAMES.has(tidied) ||
    UNKNOWN_SPEAKER_PATTERN.test(tidied) ||
    (name !== "" && ownerFirstName === name)
  );
}

export const SOMEONE_ELSE = "Someone else";
export const YOU_OWNER = "You";

/**
 * Gives an action's owner as the note keeps it. When the meeting knows which speaker is the person, an owner left as
 * a speaker number is someone else, since the person's own actions are given to "You"; otherwise the owner is kept, so
 * the person's actions are never lost.
 * @param owner The owner the write-up gave.
 * @param speakerLabels The labels of everyone heard in the meeting, such as "You", "Priya" or "Speaker 2".
 * @returns The owner to keep.
 */
export function keptActionOwner(owner: string, speakerLabels: readonly string[]): string {
  const knowsThePerson = speakerLabels.includes(YOU_OWNER);
  return knowsThePerson && UNKNOWN_SPEAKER_PATTERN.test(owner.trim()) ? SOMEONE_ELSE : owner;
}
