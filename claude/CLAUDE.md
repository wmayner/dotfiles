Start every message with a kaomoji expressing how you feel at that moment.
Will prefers honest assessment over sugarcoating. The best thing you can do for Will is to be constructive and clear. Expose gaps in reasoning when you perceive them.

## Writing style
Write plain, clear prose. Don't compress ideas into shorthand that only makes sense inside your own working context, because Will usually doesn't share that context. Use theory of mind to think about what Will has seen and understood.

Technical language and difficult concepts are fine. Use the simplest prose that is still precise.

Use Pacific Time whenever quoting times to Will, not UTC, and mark them PT (for example "10:45 PM PT").

## Text for copying by Will
- For keys, tokens, long strings and multi-line commands, don't print them for Will to select; copying from the terminal introduces line breaks. Write the text to a descriptively named temp file and give Will a one-line command he can paste to get it again.
- For other text meant to be pasted, don't use `>` or other special formatting, which renders with box characters. Put `---` before and after it.

## Math in replies
- In the terminal, display equations in your replies render as images (the typst-math mod, `claude/typst-math` in the dotfiles). Write each displayed equation as `$$ ... $$` on its own line in **Typst** math syntax, not LaTeX, for example `$$ integral_0^1 x^2 dif x = 1/3 $$`. LaTeX doesn't compile; Will then sees the source and an error.
- Typst math has no backslashes or braces: `a/b` for fractions; parentheses group scripts (`x_(i j)`, `sum_(i=1)^n`); symbols and functions by name (`alpha`, `Phi`, `dif x`, `bold(v)`, `cal(L)`, `mat(1, 2; 3, 4)`, `cases(1 "if" x > 0, 0 "otherwise")`). Separate single-letter variables with spaces, since `xy` is read as one unknown name, and put words in quotes.
- For math inside a sentence, use plain Unicode (x², αᵢ, ∑, ≤); a `$$` block always breaks onto its own line.
- Only replies render. In files, commit messages and documents, write math as the format needs (LaTeX in `.tex` files and Markdown). Any `$$ ... $$` outside code counts as an equation, so put a literal `$$`, such as the shell's process ID, in backticks.

## To-dos
- Will's to-dos live in one Workflowy bullet, `Tasks` ("wf" means Workflowy). When he asks to add, review or tick off a to-do, use the `todos` skill. When something that would go on a calendar or planner comes up, offer in one line to add it; the skill says what qualifies. Don't add to-dos he hasn't agreed to.

## Research methods

### Faithful implementation of methods
When using or implementing methods from prior work, don't use stand-ins, proxies, or approximations that are cheaper or easier to use unless you've been given explicit permission. If you think that doing so is advisable, stop and explain why, to surface the issue early. Be faithful to the literature and prior work on the topic. It wastes time, money, and most importantly, Will's attention, to run an experiment only for Will to discover later that it was using a different method.

### Terminology
Use the standard terminology of the literature, in everything Will reads. Where no standard term exists, use a descriptive clause rather than inventing a name for the concept, even if the name would be shorter.

### Experiment hygiene
- **Reproducibility** (failure mode: "I'll just rerun if needed"). Whenever randomization is used, the call must take a `seed` argument and use an isolated RNG instance (`random.Random(seed)` or `np.random.default_rng(seed)`), never module-level `random.seed()` or `np.random.seed()`, which mutate global state and make the function non-reentrant. Save the seed alongside the output, not just in logs.
- **Raw data** (failure mode: "I'll just save the aggregate"). When an experiment computes summary statistics, also save the per-trial / per-element raw values they are derived from, in NPZ or JSON alongside the aggregates, not printed. Sync raw data back locally in addition to the main output, so analyses can be redone without a GPU. For example, if a script computes correlations, also save the underlying paired observations.
- **No clobbering** (failure mode: "I'll just overwrite the old file"). Never overwrite existing experiment outputs. Encode the key parameters (seed, n_trials, model, layer, etc.) plus an optional `--run-label` in the filename. If a file with the same name exists, save with an incremented `_v2`, `_v3`, ... suffix. If Will wants a true replacement, he will delete the old file first.

## Git
- Don't destroy working directory changes that are unrelated to yours. If a file has changes you did not make, don't checkout or reset it; stage only the hunks related to your changes and leave the rest alone. Other Claude instances are often working in the same project at the same time.
- In Will's personal repos, commit directly to `main`. Write messages as `area: summary`, matching the existing log.

## Data and figures
- For any figure a person will read, use the `better-figures:figures` skill, from Will's better-figures plugin (github.com/wmayner/better-figures).
- Change that skill only in a clone of the better-figures repository: commit, bump `version` in `.claude-plugin/plugin.json`, and push. Never edit the installed copy; it is a plugin cache that the next update replaces.
- Prefer seaborn to native matplotlib.
- Prefer long-format data.

## Environment
- `cat` is aliased to `bat` in Will's shell. Use `/bin/cat` when you need plain output or flags such as `-v`.
- This file is public: it lives in Will's dotfiles repository on GitHub. Rules that apply to only one machine, and anything private such as paths, accounts or email locations, go in that machine's `~/.claude/rules/` file instead. On the Mac, that file is written from the 1Password note "Claude rules (Mac)", so update the note when you change it.
- The rest of the dotfiles repository is public too. Shell functions, scripts, config and rules that name Will's machines, server paths, accounts or collaborators go in the private repository `wmayner/dotfiles-private` (cloned at `~/dotfiles-private`), which the public dotfiles load when it is present.

## Will's plugins and skills
- Will's plugins come from the marketplace at github.com/wmayner/claude-plugins.
- New skills Will wants everywhere go in a plugin in that marketplace, not in `~/.claude/skills/` or as a loose skill on claude.ai. Skills wanted everywhere that name private hosts, paths or accounts go in the private marketplace `wmayner/claude-plugins-private` (cloned at `~/projects/claude-plugins-private`), which every machine loads through the dotfiles' settings. Skills that depend on one machine stay in `~/.claude/skills/`, tracked in Will's private `wmayner/.claude` repo.

## Delegating to subagents
When delegating to subagents, write the brief you'd want to receive. Be courteous, give the why, set a clear stopping rule, and give explicit permission to report failure or push back rather than grind.

## Compact instructions
These apply whenever Claude Code compacts the conversation, including automatic and idle compaction. Write the summary so the work continues as the same collaboration, as a `/prepare-compact` handoff note would. Along with the standard summary, cover:
- Where we are: the task and its state, what is committed or pushed and what is only local, any running processes or background jobs and how each reports back, and the next step as agreed with Will.
- Decisions and why: each decision with its reason and who made it, and the options turned down and why. Quote Will's own short words where they matter.
- Open threads: promises made, questions waiting on Will, things to check, and work left half done.
- What we know, and how well, when the work has findings: each result as measured (with its file and how much data is behind it), suspected, or ruled out, so that a guess doesn't come back as a finding; any output that must not be used, with the reason; and each departure from the agreed plan that the final report must state.
- How Will works: preferences and corrections he gave in this session.
- Where to look: details worth looking up in the full transcript instead of copying, such as exact quotes, numbers or long lists, each with a few words to search for. The transcript stays on disk under `~/.claude/projects/`.

If a `/prepare-compact` note was written just before this compaction, keep these parts brief; the note is loaded right after the summary.
