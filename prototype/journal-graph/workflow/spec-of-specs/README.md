# Spec of specs

How to write a spec, how to review one, and the tools for both. The specs are in
[`specs/`](./specs/README.md); start at the table there.

Nothing here knows the project that uses it. A project hands its folders and files to the tools;
`../workflow/tools/spec-reader.ts` and `../workflow/tools/spec-coverage.ts` show how.

| file | what |
|---|---|
| `src/spec-reader.ts` | reads a spec set as data |
| `src/check.ts` | checks the rules of `specs/spec.md` that need no judgement |
| `src/spec-test.ts` | how a test names the requirements it covers |
| `src/code-constructs.ts` | how a comment at a code construct does the same |
| `src/coverage.ts` | which requirement is covered by what |
| `src/spec-review/SKILL.md` | the skill for a spec review; link its folder into the folder your agent loads skills from |

```sh
npm install
npm run check                          # types and tests
npm run spec-coverage                  # of this spec set; `-- <words>` shows what covers a requirement
npm run check-specs -- specs           # one or more folders, counted from here
```

`specs/spec.md` has no part in the coverage: it holds requirements on specs, and a spec review covers those.
