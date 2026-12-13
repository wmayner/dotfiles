# typst-math

A mod for Claude Code that renders math in the terminal.

Claude writes display math in Typst (which is like LaTeX but compiles faster). This mod then compiles it into an image and displays it in your terminal using the [Kitty Graphics Protocol](https://sw.kovidgoyal.net/kitty/graphics-protocol/).

![](demo.png)

## Requirements

- **A terminal that supports the [kitty graphics protocol](https://sw.kovidgoyal.net/kitty/graphics-protocol/)**, such as [Kitty](https://sw.kovidgoyal.net/kitty/) or [Ghostty](https://ghostty.org/).
- **[Typst](https://typst.app/open-source/#download)** version 0.11 or newer.
- **Claude Code** version 2.1.310 or newer.

## How to install

- Add the `typst-math/` directory to your `~/.claude/skills/`.
- Add something like the following to your `~/.claude/CLAUDE.md`:
  ```markdown
  # Math
  Display equations render as images (typst-math mod). Write each displayed
  equation as `$$ ... $$` on its own line using **Typst** math syntax, not LaTeX,
  e.g. `$$ integral_0^1 x^2 dif x = 1/3 $$`. For inline math in a sentence,
  use plain Unicode (x², αᵢ, ∑, ≤).
  ```
- Set the options in `.claude-plugin/plugin.json` for your terminal (most importantly `color`, `cellWidthPx`, and `cellHeightPx`).

## Options

These are located in `.claude-plugin/plugin.json`.

| Option         | Default   | Meaning                                    |
| -------------- | --------- | ------------------------------------------ |
| `typstPath`    | `typst`   | Path or name of the typst binary           |
| `color`        | `#3c3836` | Text color for equations                   |
| `scale`        | `1`       | Math size; 1.2 = 20% larger                |
| `cellWidthPx`  | `14`      | Terminal cell width in pixels              |
| `cellHeightPx` | `34`      | Terminal cell height in pixels             |

The default `color` is dark gray. If your terminal uses a dark theme, change it to something light so that the text is visible.

Options `cellWidthPx` and `cellHeightPx` control the resolution at which equations are rendered. Run the following command in bash or zsh to get the height and width for your terminal.

```sh
printf '\e[16t'; IFS=';' read -rs -t 1 -d t _ h w && echo "width $w, height $h"
```
If you don't set these to match your terminal, the equations may look blurry or pixelated. Note that cell width and height change when you change your terminal's font size.

## Cache

Rendered equations are cached as PNG files in `~/.claude/plugins/data/typst-math-*`. The cache is never pruned; delete that directory whenever you like to reclaim space.

