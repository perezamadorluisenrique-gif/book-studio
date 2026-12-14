# Start with the contract

A command-line tool is a promise. Other programs, shell scripts and tired people at 2 a.m. will lean on it, so the first design question is not *how* it works but *what it promises*.[^promise]

## Three things to fix first

Before you write any code, decide these three things and write them down:

1. The **inputs**: arguments, flags, standard input and environment variables.
2. The **outputs**: what goes to standard output, what goes to standard error.
3. The **exit codes**: what a caller can learn without reading a word of text.

## A tiny example

The tool below reads numbers from standard input and prints their sum. It follows the contract: data on standard output, problems on standard error, a non-zero exit code on failure.

```python
import sys

def main() -> int:
    total = 0.0
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            total += float(line)
        except ValueError:
            print(f"not a number: {line!r}", file=sys.stderr)
            return 2
    print(total)
    return 0

if __name__ == "__main__":
    sys.exit(main())
```

## Exit codes

Keep the list short and stable. Callers will write `if` statements against it.

| Code | Meaning | Who acts on it |
|------|---------|----------------|
| 0 | Success | the caller carries on |
| 1 | The work ran and found a problem | a person reads the report |
| 2 | Bad command line or bad input | the caller fixes the call |
| 130 | Interrupted by the user | nobody; it was on purpose |

> A tool that exits 0 after failing is worse than a tool that crashes. The crash at least tells the truth.

[^promise]: The idea is older than most tools in use today: the Unix habit of small programs that do one thing and compose through text streams.
