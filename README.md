<p align="center">
  <img src="docs/images/masthead.jpg" width="100%" alt="LightTale Forge — Map the story. Write the scene.">
</p>

<p align="center">
  <a href="#try-the-board">Try the board</a> ·
  <a href="docs/images/tour.gif">Watch the tour</a> ·
  <a href="docs/guide.md#run-locally">Set up the full app</a> ·
  <a href="#write-in-obsidian">Obsidian theme</a> ·
  <a href="docs/guide.md#verification">Run the tests</a>
</p>

**LightTale Forge** is a visual writing app for fiction writers. Lay out scenes and notes on a canvas, connect clues to their payoffs, and draft the manuscript alongside your outline.

[![The Salt Archive workspace with chapters on the left, connected scenes in the middle and an inline editor on the right](docs/images/writing.jpg)](docs/images/writing.jpg)

**The board and the manuscript have independent orders.** Put the final reveal beside the opening scene to check the foreshadowing. Your readers still get the chapters in the order you set in the outline.

## Try the board

With [Node.js](https://nodejs.org/) 22.18 or later and npm installed, run the browser demo locally.

```sh
git clone https://github.com/arielyte/LightTale-Forge.git
cd LightTale-Forge
npm ci
npm run dev
```

Open [localhost:5173/demo](http://localhost:5173/demo). Drag a scene, connect it to a note, then open the editor. The demo stores changes in this browser and runs without an account or database.

For accounts, multiple projects and server saves, follow the [full setup guide](docs/guide.md#run-locally). The API requires MongoDB with transaction support.

## From outline to draft

### Keep the whole story in view

Search the illustrated library by title or description. Quick view takes you straight to a project's workspace.

[![Four illustrated projects in the library, with search and grid or list controls](docs/images/library.jpg)](docs/images/library.jpg)

### Write without losing your place

Edit a scene beside the board or expand it into a quiet writing view. Both editors share the same draft. Press **Esc** to return to the board.

[![Expanded editor for First Light, with a manuscript column, scene status, word count and save indicator](docs/images/editor.jpg)](docs/images/editor.jpg)

### Take the manuscript with you

On smaller screens, switch between **Outline**, **Board** and **Edit**. Tap a preview to see it at full size.

<p align="center">
  <a href="docs/images/outline-phone.jpg"><img src="docs/images/outline-phone.jpg" width="31%" alt="Chapter outline and scene ordering on a phone"></a>
  <a href="docs/images/board-phone.jpg"><img src="docs/images/board-phone.jpg" width="31%" alt="Connected scene cards on a phone"></a>
  <a href="docs/images/edit-phone.jpg"><img src="docs/images/edit-phone.jpg" width="31%" alt="Scene editing on a phone"></a>
</p>

## How saving works

In a signed-in workspace, **Saved** means the server acknowledged the write. If a save fails, retry it or [recover a browser draft](docs/guide.md#recover-unsaved-drafts) on the same device, browser profile and origin. If another tab has changed the scene, review the conflict before overwriting its version.

## Write in Obsidian

Bring the lighthouse, map contours and literary typography to your vault. The **LightTale Forge** theme includes dark and light modes, runs offline and requires no plugins. It changes how your notes look and keeps them separate from the web app.

[Download the theme ZIP](https://github.com/arielyte/LightTale-Forge/raw/refs/heads/main/obsidian/LightTale-Forge-1.0.0.zip) · [Installation and sample note](obsidian/README.md) · [Light mode preview](obsidian/previews/light.jpg)

[![Dark theme preview with the Greyhaven manuscript in a sample Obsidian pane](obsidian/previews/dark.jpg)](obsidian/README.md)

## Under the hood

| Layer | Built with |
| --- | --- |
| Writing interface | React, TypeScript, React Router, Vite |
| Story board | React Flow |
| API and storage | Express, Mongoose, MongoDB |
| Verification | Node.js test runner and Playwright |

[File guide](docs/guide.md#file-guide) · [Data model](mermaid-diagram.png) · [Production configuration](docs/guide.md#production) · [Browser checklist](docs/guide.md#browser-checklist)

Created by [arielyte](https://github.com/arielyte).
