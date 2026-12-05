# Staging Mind for Obsidian

Staging Mind helps you speak well in work meetings: it writes up your meetings, keeps cue lists and talking points for
what's coming up, and lets you rehearse. This plugin connects your Obsidian vault to your Staging Mind account.

**How it works:** Staging Mind only adds to your vault. Its notes are copied into one folder, and it never changes your
own notes. Notes in the folders you tick are synced to your account, one way.

- **A copy of your Staging Mind notes in your vault.** Meeting write-ups, cue lists and talking points are copied into a
  folder in your vault (`Staging Mind` unless you change it), so you can read them, link to them and search them in Obsidian. It works on your phone too.
- **You choose which of your notes it syncs.** Nothing is read until you turn on **Sync ticked notes** and tick
  folders of your vault. Both are off at first. Then the notes in the ticked folders are kept with your Staging Mind
  account, encrypted, so meetings on your phone or without your vault can use them. Notes tagged `personal`, or with
  your hidden tag, are never read, shown or sent anywhere.

## You need a Staging Mind account

The plugin does nothing until you sign in to a Staging Mind account. Sign-up is free at
[app.stagingmind.dev](https://app.stagingmind.dev). **Some features need a paid plan:** the notes Staging Mind writes
for you come from meetings and rehearsals, and how many you can have depends on your plan. Copying notes into your
vault costs nothing extra.

## How to use it

1. Install and turn on the plugin, then open its settings.
2. Choose **Sign in**. The plugin shows a one-time code and opens a page on app.stagingmind.dev. Check the code
   matches and approve it. You never type a password into Obsidian.
3. Your Staging Mind notes are copied into the Staging Mind folder. Run **Staging Mind: Sync now** from the command
   palette at any time. The plugin also syncs when Obsidian starts and every 15 minutes (you can change this, or set
   it to 0). Between syncs it checks every minute for new Staging Mind notes, so a meeting's write-up and your actions
   board reach the vault within a minute or so, with a notice you can click to open the write-up.

## What the plugin changes in your vault

- It only ever writes inside the Staging Mind folder.
- Every note it writes carries a `stagingmind_id` in its front matter. It only replaces or removes notes that carry
  one. A note of yours in the Staging Mind folder, without a `stagingmind_id`, is never touched, even if it has the
  same name.
- When a note is deleted from your Staging Mind account, its copy goes to your bin (as set in Obsidian), so you can get
  it back.
- The mirror is one way. Edits you make to a copy are replaced the next time that note changes on Staging Mind. The
  one exception is the actions board, `Staging Mind/Actions.md`: an action you tick, untick or move in or out of Done
  there is marked done or open in your account, so the Actions page on Staging Mind agrees, and the board is copied
  back with it in place. A board with ticks not yet sent is never copied over.
- Transcripts are never copied: Staging Mind doesn't keep them.

## Network use

The plugin talks only to the Staging Mind API at `https://api.stagingmind.dev` (you can point it at another address in
the advanced settings if you run Staging Mind yourself). It uses Obsidian's own `requestUrl`. It sends:

| When | What is sent |
|---|---|
| You choose Sign in | A request for a one-time code, then a check every few seconds until you approve it |
| On start, every N minutes, and when you choose Sync now | A request for the list of your Staging Mind notes, then a request for each note that changed |
| Every minute between syncs, unless syncing is set to 0 | A request for the list of your Staging Mind notes, then a request for each note that changed, only when the list changed |
| On each sync, only when **Sync ticked notes** is on | The text of each ticked note that is new or changed, and a request to remove each one deleted, unticked or hidden since. Notes tagged `personal` or with your hidden tag are never sent |
| On a sync after you tick, untick or move an action on the actions board | The meeting write-up with that action ticked or unticked, and the actions board written again to match. Only Staging Mind's own files are sent |
| You choose Sign out | A request to end the sign-in |

Every request carries the sign-in token the plugin keeps in its own `data.json` in your vault's `.obsidian` folder.
There is no tracking, no analytics and no ads.

## Your private notes

The plugin reads none of your own notes until you tick a folder under **Folders to sync** and turn on
**Sync ticked notes**. Then each note in a ticked area is kept with your Staging Mind account, encrypted, under
`Synced notes`, and kept up to date: changed notes are sent again, and notes you delete, move out of a ticked area or
hide are removed from the account. Synced notes are never copied back into the Staging Mind folder. You can export or
delete them from Settings on app.stagingmind.dev. A note is checked by its folder before it is opened, and by its tags
before it is sent, so notes tagged `personal`, or with the hidden tag you set, never leave your device. The plugin only
ever writes inside the Staging Mind folder.

## Privacy

Staging Mind keeps the notes it writes for you, and the notes you choose to sync, encrypted, and you can export or
delete them. Your code is read, then forgotten. Audio and transcripts are never kept.

The full privacy policy is at [stagingmind.dev/privacy](https://stagingmind.dev/privacy).

## Building it

```sh
npm install
npm test
npm run build   # writes main.js
```

Copy `main.js` and `manifest.json` into `<your vault>/.obsidian/plugins/staging-mind/` to try a build.

## Licence

The plugin is open source under the MIT licence. See [LICENSE](LICENSE). The Staging Mind name and logo are not
covered by the licence; they are covered by the [terms of use](https://stagingmind.dev/terms).
