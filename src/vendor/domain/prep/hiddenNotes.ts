import { findInlineTags, readFrontMatter, splitFrontMatter, tidyTag } from "./obsidianNotes.js";

export const ALWAYS_HIDDEN_TAG = "personal";

/**
 * Lists every tag a note carries: the tags in its front matter and the "#tags" in its text, each once, without "#"
 * and in lower case.
 * @param text The note's whole text, front matter included.
 * @returns The note's tags.
 */
export function noteTagsOf(text: string): readonly string[] {
  const { frontMatterText, body } = splitFrontMatter(text);
  return [...new Set([...readFrontMatter(frontMatterText).tags, ...findInlineTags(body)])];
}

/**
 * Says whether a note carries one of the hidden tags, or a tag nested under one, such as "personal/health" under
 * "personal". A note that does is never read, shown or sent anywhere.
 * @param tags The note's tags, tidied.
 * @param hiddenTags The hidden tags, as the person wrote them.
 * @returns True when the note must be left out.
 */
export function hasHiddenTag(tags: readonly string[], hiddenTags: readonly string[]): boolean {
  const tidiedHiddenTags = hiddenTags.map(tidyTag).filter((tag) => tag !== "");
  return tags.some((tag) => tidiedHiddenTags.some((hiddenTag) => tag === hiddenTag || tag.startsWith(`${hiddenTag}/`)));
}

/**
 * Says whether a note must be kept out of everything: it is tagged "personal", or with the person's own hidden tag, in
 * its front matter or its text, or with a tag nested under either.
 * @param text The note's whole text.
 * @param hiddenTag The person's own hidden tag, or "" for none.
 * @returns True when the note must never be read, shown or sent.
 */
export function isHiddenNoteText(text: string, hiddenTag: string): boolean {
  return hasHiddenTag(noteTagsOf(text), [ALWAYS_HIDDEN_TAG, hiddenTag]);
}
