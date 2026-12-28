# LightTale Forge for Obsidian

A writing theme based on LightTale Forge’s Living Atlas. An engraved coastline opens each note. The lighthouse sweeps the sea on empty tabs, then stays still when you start writing.

![Dark reading view with the lighthouse and a Greyhaven manuscript](previews/dark.jpg)

[Light mode](previews/light.jpg) · [Empty tab](previews/new-tab.jpg) · [Narrow layout](previews/narrow.jpg) · [Sample note](The%20Last%20Light%20of%20Greyhaven.md)

## Install

1. [Download the theme ZIP](https://github.com/arielyte/LightTale-Forge/raw/refs/heads/main/obsidian/LightTale-Forge-1.0.0.zip), extract it and copy the **LightTale Forge** folder into your vault’s hidden `.obsidian/themes/` folder. For a vault with a custom configuration folder, use its `themes` directory instead.
2. Check that `.obsidian/themes/LightTale Forge/` directly contains `manifest.json` and `theme.css`.
3. Reopen the vault and select **Settings → Appearance → Themes → LightTale Forge**. Pick Dark for charcoal and eucalyptus, or Light for paper and dark ink.
4. Optionally copy **The Last Light of Greyhaven.md** into the vault alongside your notes. Its links are writing prompts for two more notes.

Only the two files in the theme folder are required. The theme has no scripts, network requests or server dependencies. It does not import manuscripts, change note contents or connect to the LightTale Forge web app.

## Make it yours

Turn on **Show inline title** for the chart above the title. To hide it in a particular note, add `ltf-plain` to the note’s existing `cssclasses` list, or start a new note with these properties.

```yaml
---
cssclasses:
  - ltf-plain
---
```

Use this callout for a plot clue or a reminder.

```md
> [!lighthouse] From the keeper’s ledger
> Two flashes for the rocks. Three for the dead.
```

A Markdown horizontal rule displays the book emblem in Reading view. Use your system’s reduced-motion setting for a stationary beacon. Obsidian’s own font preferences can override the bundled typefaces.

## Visual system

The reading and editing panes use Newsreader, with DM Sans for navigation. The theme also styles the file explorer, tabs, selections, search, dialogs, tables, task lists, code, properties, graph colors and Canvas. Canvas uses contours from the scene board.

The palette is defined at the top of `theme.css`. The compact lighthouse panorama comes from `public/library/night.webp`. The route, book, compass and contours adapt the drawings in `src/LibraryChart.tsx` and `src/BoardMap.tsx`. Font files are embedded with their SIL Open Font License notices. All artwork and font data are at the end of the stylesheet.

## Verification

The previews are Chromium renderings of sample panes using the Obsidian 1.16.2 base stylesheet. The check covered 24 combinations of reading, editing, empty and Canvas panes, two color schemes and widths of 320, 390 and 1320 pixels. Native desktop and mobile integration remains unverified.

For a native check, open the sample, rename the title, edit the last paragraph and switch to Reading view. Try a new tab with reduced motion enabled and disabled. Then open a Canvas, select a colored node and verify you can drag it and still see connections. Switch themes in Appearance to revert.
