# Make errors useful

An error message has one job: help the person fix the problem without opening the source code.

## Say what, where and what next

A good message names the **thing** that failed, **where** it was found, and **what to try**. Compare:

```text
error: invalid input
```

```text
error: line 14 of prices.txt: "12,5" is not a number (use a dot: 12.5)
```

The second one costs a few more lines of code and saves every user a trip to the issue tracker.

## Colour, but never only colour

Colour helps people scan output, but a log file or a screen reader gets no benefit from it. Rules that hold up:

- Turn colour off when standard output is not a terminal.
- Honour the `NO_COLOR` environment variable.
- Never carry meaning in colour alone: write `error:` or `warning:` too.

## Machine-readable output

Offer `--json` for scripts, and keep the human format free to change. The two audiences want different things, and mixing them freezes your wording forever.

The cost of each choice is easy to list:

| Choice | Good for | Cost |
|--------|----------|------|
| Plain text | people at a terminal | fragile to parse |
| `--json` | scripts and CI | one more format to test |
| Exit code only | shell `if` | no detail |
