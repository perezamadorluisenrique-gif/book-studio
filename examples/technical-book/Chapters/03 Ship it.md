# Ship it

A tool nobody can install is a draft. Shipping is a design step like any other.

## One command to install

Pick the channel your readers already use, and make the first run work with no setup. If they need to read a page of instructions before the first success, many will leave.

## Test the contract, not the internals

Write tests that run the real program and check what the contract promises: output, errors and exit code.

```bash
printf '1\n2\n3\n' | python sum.py     # prints 6.0, exits 0
printf '1\nx\n' | python sum.py        # prints an error, exits 2
```

If those two lines keep passing, you can rewrite everything behind them.

## Build in CI

Run the same checks on every change. A book works the same way: this one is rebuilt by a workflow each time its text changes, and the PDF and EPUB come out as downloads.

## A short release checklist

- [ ] The version number is bumped and the changelog says what changed.
- [ ] The tests pass on a clean machine.
- [ ] The install command in the README works from scratch.
- [ ] The exit codes in the documentation match the code.
