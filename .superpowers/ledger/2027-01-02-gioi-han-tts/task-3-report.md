# Task 3 report
- limiter(n: number | (() => number)): size read at each decision, min 1; active++ at wake-up; lowering never stops running tasks.
- pipeline: ConvertOptions.concurrency accepts a function; beforeCall(signal) awaited after the backoff + throwIfAborted, before the synthesize try block, outside the attempt count. A non-abort rejection sets `unexpected` and aborts the run (stop). Cache identity and 1,2,4 s backoff untouched.
- Tests added: 3 limiter, 3 pipeline. Full suite 1860 passed, typecheck clean.
- Note: the brief's "exactly 3 running" test counts running tasks (1..3) after task 0 ends; started list is [0,1,2,3].
